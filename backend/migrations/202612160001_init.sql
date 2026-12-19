CREATE TABLE users (
    id UUID PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    quota_bytes BIGINT NOT NULL CHECK (quota_bytes > 0),
    used_bytes BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (email = lower(email)),
    CHECK (used_bytes >= 0 AND used_bytes <= quota_bytes),
    CHECK (char_length(display_name) BETWEEN 1 AND 80)
);

CREATE TABLE sessions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash BYTEA NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    CHECK (expires_at > created_at)
);

CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE drive_items (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id UUID,
    kind TEXT NOT NULL CHECK (kind IN ('folder', 'file')),
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 255),
    mime_type TEXT,
    size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
    blob_key UUID UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, owner_id),
    CHECK (parent_id IS NOT NULL OR kind = 'folder'),
    CHECK (
        (kind = 'folder' AND blob_key IS NULL AND mime_type IS NULL AND size_bytes = 0)
        OR
        (kind = 'file' AND blob_key IS NOT NULL AND mime_type IS NOT NULL AND parent_id IS NOT NULL)
    ),
    -- La clave compuesta impide que un elemento cuelgue de la carpeta de otro usuario.
    FOREIGN KEY (parent_id, owner_id) REFERENCES drive_items (id, owner_id) ON DELETE CASCADE
);

-- Un solo nombre activo por carpeta, sin distinguir mayúsculas.
CREATE UNIQUE INDEX drive_items_owner_parent_name_uidx
    ON drive_items (owner_id, parent_id, lower(name)) NULLS NOT DISTINCT;

-- Cada usuario tiene como máximo una carpeta raíz.
CREATE UNIQUE INDEX drive_items_one_root_per_owner_uidx
    ON drive_items (owner_id) WHERE parent_id IS NULL;

CREATE INDEX drive_items_owner_parent_idx ON drive_items (owner_id, parent_id);

