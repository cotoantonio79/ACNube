use std::{
    collections::HashSet,
    io::ErrorKind,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct Storage {
    blobs_dir: PathBuf,
    temp_dir: PathBuf,
}

impl Storage {
    pub async fn new(root: &Path) -> Result<Self, std::io::Error> {
        let blobs_dir = root.join("blobs");
        let temp_dir = root.join(".tmp");
        tokio::fs::create_dir_all(&blobs_dir).await?;
        tokio::fs::create_dir_all(&temp_dir).await?;
        Ok(Self {
            blobs_dir,
            temp_dir,
        })
    }

    pub fn new_temp_path(&self) -> PathBuf {
        self.temp_dir.join(format!("upload-{}.tmp", Uuid::new_v4()))
    }

    pub fn blob_path(&self, blob_key: Uuid) -> PathBuf {
        self.blobs_dir.join(blob_key.to_string())
    }

    /// Mueve una subida temporal a su ubicación definitiva dentro de `storage/`.
    pub async fn commit_temp(&self, temp_path: &Path, blob_key: Uuid) -> std::io::Result<()> {
        let destination = self.blob_path(blob_key);
        match tokio::fs::rename(temp_path, &destination).await {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == ErrorKind::NotFound => Err(error),
            Err(_) => {
                // En algunos sistemas `rename` falla entre unidades distintas.
                tokio::fs::copy(temp_path, &destination).await?;
                tokio::fs::remove_file(temp_path).await?;
                Ok(())
            }
        }
    }

    pub async fn open_blob(&self, blob_key: Uuid) -> std::io::Result<tokio::fs::File> {
        tokio::fs::File::open(self.blob_path(blob_key)).await
    }

    pub async fn remove_blob(&self, blob_key: Uuid) {
        if let Err(error) = tokio::fs::remove_file(self.blob_path(blob_key)).await
            && error.kind() != ErrorKind::NotFound
        {
            tracing::warn!(%error, %blob_key, "No se pudo borrar un blob");
        }
    }

    pub async fn remove_temp(&self, temp_path: &Path) {
        if let Err(error) = tokio::fs::remove_file(temp_path).await
            && error.kind() != ErrorKind::NotFound
        {
            tracing::warn!(%error, "No se pudo borrar una subida temporal");
        }
    }

    /// Elimina restos de subidas o blobs que ya no referencia la base de datos.
    pub async fn cleanup_orphans(
        &self,
        referenced: &HashSet<Uuid>,
        older_than: Duration,
    ) -> Result<usize, std::io::Error> {
        let now = SystemTime::now();
        let mut removed = 0;
        self.cleanup_directory(&self.temp_dir, now, older_than, |_| true, &mut removed)
            .await?;
        self.cleanup_directory(
            &self.blobs_dir,
            now,
            older_than,
            |name| {
                Uuid::parse_str(name)
                    .map(|key| !referenced.contains(&key))
                    .unwrap_or(false)
            },
            &mut removed,
        )
        .await?;
        Ok(removed)
    }

    async fn cleanup_directory<F>(
        &self,
        directory: &Path,
        now: SystemTime,
        older_than: Duration,
        should_remove: F,
        removed: &mut usize,
    ) -> Result<(), std::io::Error>
    where
        F: Fn(&str) -> bool,
    {
        let mut entries = tokio::fs::read_dir(directory).await?;
        while let Some(entry) = entries.next_entry().await? {
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            if name == ".gitkeep" || !should_remove(name) {
                continue;
            }
            let metadata = match entry.metadata().await {
                Ok(metadata) => metadata,
                Err(error) if error.kind() == ErrorKind::NotFound => continue,
                Err(error) => return Err(error),
            };
            let is_old = metadata
                .modified()
                .ok()
                .and_then(|modified| now.duration_since(modified).ok())
                .is_some_and(|age| age >= older_than);
            if metadata.is_file() && is_old {
                match tokio::fs::remove_file(entry.path()).await {
                    Ok(()) => *removed += 1,
                    Err(error) if error.kind() == ErrorKind::NotFound => {}
                    Err(error) => return Err(error),
                }
            }
        }
        Ok(())
    }
}
