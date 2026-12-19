import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { chromium, type Page } from "playwright-core";

const baseUrl = (process.env.ACNUBE_E2E_URL ?? "http://127.0.0.1:8080").replace(
  /\/$/,
  "",
);
const screenshotDir = process.env.ACNUBE_SCREENSHOT_DIR;

const browserCandidates = [
  process.env.ACNUBE_BROWSER_PATH,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/microsoft-edge",
  "/usr/bin/google-chrome",
].filter((candidate): candidate is string => Boolean(candidate));

const executablePath = browserCandidates.find((candidate) => existsSync(candidate));
if (!executablePath) {
  throw new Error(
    "No se encontró Edge ni Chrome. Define ACNUBE_BROWSER_PATH con la ruta del navegador.",
  );
}

async function screenshot(page: Page, name: string) {
  if (!screenshotDir) return;
  mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({
    path: path.join(screenshotDir, name),
    fullPage: true,
    animations: "disabled",
  });
}

async function createFolder(page: Page, name: string) {
  await page.locator(".drive-sidebar").getByRole("button", { name: "Nueva carpeta" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nombre").fill(name);
  await dialog.getByRole("button", { name: "Crear carpeta" }).click();
  await dialog.waitFor({ state: "hidden" });
}

async function readDownload(page: Page, filename: string): Promise<string> {
  const link = page.getByRole("link", { name: filename, exact: true });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    link.click(),
  ]);
  assert.equal(download.suggestedFilename(), filename);
  const downloadPath = await download.path();
  assert.ok(downloadPath, "La descarga debe tener una ruta temporal");
  return readFileSync(downloadPath, "utf8");
}

async function main() {
  console.log(`Verificando ACNube en ${baseUrl}`);
  const browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    locale: "es-ES",
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);

  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  try {
    // 1. Pantalla de inicio de sesión y registro.
    await page.goto(`${baseUrl}/`);
    await page.waitForURL(/\/login$/);
    await page.getByRole("heading", { name: "Te damos la bienvenida" }).waitFor();
    await screenshot(page, "01-login.png");
    console.log("Inicio de sesión visible");

    await page.getByRole("link", { name: "Crea tu espacio" }).click();
    await page.waitForURL(/\/register$/);
    await screenshot(page, "02-registro.png");

    const email = `e2e.${Date.now()}@example.com`;
    const password = "clave-segura-e2e";
    await page.getByLabel("Nombre visible").fill("Ana E2E");
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Contraseña", { exact: true }).fill(password);
    await page.getByLabel("Repite la contraseña").fill(password);
    await page.getByRole("button", { name: "Crear mi espacio" }).click();
    await page.waitForURL(/\/drive$/);
    await page.getByRole("heading", { name: "Mi ACNube", level: 1 }).waitFor();
    await page.getByText("Esta carpeta está vacía").waitFor();
    await screenshot(page, "03-mi-unidad.png");
    console.log("Registro y entrada a Mi ACNube");

    // 2. Crear carpetas anidadas.
    await createFolder(page, "Documentos");
    await page.getByRole("link", { name: "Documentos", exact: true }).waitFor();
    await page.getByRole("link", { name: "Documentos", exact: true }).click();
    await page.waitForURL(/\/drive\/[0-9a-f-]+$/);
    await page.getByRole("heading", { name: "Documentos", level: 1 }).waitFor();
    await createFolder(page, "Proyectos");
    await page.getByRole("link", { name: "Proyectos", exact: true }).waitFor();
    console.log("Carpetas Documentos y Proyectos creadas");

    // 3. Subir dos archivos mediante el input real del navegador.
    await page.locator('input[type="file"]').setInputFiles([
      {
        name: "notas.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("hola desde ACNube\n"),
      },
      {
        name: "diseño final.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("contenido unicode"),
      },
    ]);
    const uploadPanel = page.locator(".upload-panel");
    await uploadPanel.getByText("Subidas completadas", { exact: true }).waitFor();
    await uploadPanel.getByText("Listo", { exact: true }).first().waitFor();
    assert.equal(await uploadPanel.locator(".upload-item").count(), 2);
    await page.getByRole("link", { name: "notas.txt", exact: true }).waitFor();
    await page.getByRole("link", { name: "diseño final.txt", exact: true }).waitFor();
    await screenshot(page, "04-archivos-subidos.png");
    await page.getByRole("button", { name: "Cerrar panel de subidas" }).click();
    await uploadPanel.waitFor({ state: "hidden" });
    console.log("Subida múltiple completada");

    // 4. Arrastrar y soltar también llega al mismo flujo de subida.
    await page.evaluate(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(
        new File(["archivo arrastrado"], "arrastrado.txt", { type: "text/plain" }),
      );
      document.querySelector(".file-surface")?.dispatchEvent(
        new DragEvent("dragenter", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    });
    await page.locator(".drop-overlay").waitFor();
    await page.evaluate(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(
        new File(["archivo arrastrado"], "arrastrado.txt", { type: "text/plain" }),
      );
      document.querySelector(".file-surface")?.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    });
    await page.locator(".drop-overlay").waitFor({ state: "hidden" });
    await uploadPanel.getByText("Subidas completadas", { exact: true }).waitFor();
    await page.getByRole("link", { name: "arrastrado.txt", exact: true }).waitFor();
    await page.getByRole("button", { name: "Cerrar panel de subidas" }).click();
    await uploadPanel.waitFor({ state: "hidden" });
    console.log("Arrastrar y soltar completado");

    // Comprobación visual de la lista en un móvil; después se vuelve al escritorio.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("link", { name: "notas.txt", exact: true }).waitFor();
    await screenshot(page, "06-carpeta-en-movil.png");
    await page.setViewportSize({ width: 1440, height: 960 });

    // 5. Renombrar y mover.
    const notesRow = page
      .locator(".file-row")
      .filter({ has: page.getByRole("link", { name: "notas.txt", exact: true }) });
    await notesRow.getByRole("button", { name: "Renombrar notas.txt" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nombre").fill("notas-final.txt");
    await dialog.getByRole("button", { name: "Guardar nombre" }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("link", { name: "notas-final.txt", exact: true }).waitFor();

    await page.getByRole("button", { name: "Mover notas-final.txt" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByText("Elige la carpeta donde quieres guardar este elemento.").waitFor();
    const destination = dialog.locator(".move-option").filter({ hasText: "Proyectos" });
    await destination.click();
    assert.equal(await destination.locator('input[type="radio"]').isChecked(), true);
    await dialog.getByRole("button", { name: "Mover aquí" }).click();
    await dialog.waitFor({ state: "hidden" });
    await page
      .getByRole("link", { name: "notas-final.txt", exact: true })
      .waitFor({ state: "hidden" });
    console.log("Renombrado y movimiento realizados");

    // 6. Entrar a la carpeta destino y descargar los archivos.
    await page.getByRole("link", { name: "Proyectos", exact: true }).click();
    await page.getByRole("heading", { name: "Proyectos", level: 1 }).waitFor();
    await page.getByRole("link", { name: "notas-final.txt", exact: true }).waitFor();
    // Recargar una ruta profunda sirve index.html y conserva la carpeta y la sesión.
    await page.reload();
    await page.getByRole("heading", { name: "Proyectos", level: 1 }).waitFor();
    await page.getByRole("link", { name: "notas-final.txt", exact: true }).waitFor();
    await screenshot(page, "05-carpeta-proyectos.png");
    assert.equal(
      await readDownload(page, "notas-final.txt"),
      "hola desde ACNube\n",
    );

    await page
      .locator(".breadcrumbs")
      .getByRole("link", { name: "Documentos", exact: true })
      .click();
    await page.getByRole("heading", { name: "Documentos", level: 1 }).waitFor();
    assert.equal(
      await readDownload(page, "diseño final.txt"),
      "contenido unicode",
    );
    console.log("Descargas verificadas byte a byte");

    // 7. Eliminamos la carpeta con todo su contenido.
    await page
      .locator(".breadcrumbs")
      .getByRole("link", { name: "Mi ACNube", exact: true })
      .click();
    await page.getByRole("heading", { name: "Mi ACNube", level: 1 }).waitFor();
    await page.getByRole("button", { name: "Eliminar Documentos" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByText(/También se eliminará todo el contenido/).waitFor();
    await dialog.getByRole("button", { name: "Sí, eliminar" }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("link", { name: "Documentos", exact: true }).waitFor({ state: "hidden" });
    await page.getByText("Esta carpeta está vacía").waitFor();
    await page.locator(".storage-head small").getByText("0 B de 5 GB").waitFor();
    console.log("Borrado en cascada y cuota liberada");

    // 8. Cerrar sesión, volver a entrar y recargar.
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.waitForURL(/\/login$/);
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Contraseña").fill(password);
    await page.getByRole("button", { name: "Entrar a mi nube" }).click();
    await page.waitForURL(/\/drive$/);
    await page.getByRole("heading", { name: "Mi ACNube", level: 1 }).waitFor();
    await page.reload();
    await page.getByRole("heading", { name: "Mi ACNube", level: 1 }).waitFor();
    await page.getByText("Ana E2E").first().waitFor();

    // 9. Comprobación responsive del menú lateral.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("heading", { name: "Mi ACNube", level: 1 }).waitFor();
    await screenshot(page, "08-mi-unidad-movil.png");
    const menuButton = page.getByRole("button", { name: "Abrir menú lateral" });
    await menuButton.click();
    await page.locator(".drive-app.sidebar-open").waitFor();
    await page.locator(".drive-sidebar .storage-card").waitFor();
    await screenshot(page, "09-menu-lateral-movil.png");
    await page.locator(".drive-sidebar").getByRole("button", { name: "Cerrar menú lateral" }).click();
    await page.locator(".drive-app.sidebar-open").waitFor({ state: "detached" });

    assert.deepEqual(pageErrors, [], `Errores JavaScript: ${pageErrors.join("\n")}`);
    console.log("Sesión, cierre, nuevo inicio y recarga correctos");
    console.log("E2E completado sin errores.");
  } catch (error) {
    if (screenshotDir) {
      mkdirSync(screenshotDir, { recursive: true });
      await page.screenshot({
        path: path.join(screenshotDir, "error-e2e.png"),
        fullPage: true,
      });
    }
    console.error(`URL al fallar: ${page.url()}`);
    console.error(`Texto visible: ${(await page.locator("body").innerText()).slice(0, 1200)}`);
    console.error(`Errores JavaScript: ${pageErrors.join(" | ") || "ninguno"}`);
    throw error;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
