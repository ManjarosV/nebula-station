use serde::Serialize;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Emitter;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const PAYLOAD_MAGIC: &[u8] = b"NEBULA_PAYLOAD_V1\0";
const FOOTER_LEN: usize = 8 + 18; // 8 bytes payload_len(u64 LE) + 18 bytes magic

#[derive(serde::Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct InstallOptions {
    install_path: Option<String>,
    source_dir: Option<String>,
    create_desktop_shortcut: Option<bool>,
    launch_after_install: Option<bool>,
}

#[derive(Serialize, Clone)]
struct ProgressPayload<'a> {
    percent: u8,
    phase: &'a str,
    message: &'a str,
}

fn emit(app: &tauri::AppHandle, percent: u8, phase: &'static str, message: &str) {
    let _ = app.emit(
        "install:progress",
        ProgressPayload {
            percent,
            phase,
            message,
        },
    );
}

fn normalize_lexical(p: &Path) -> PathBuf {
    use std::path::Component;
    let mut out = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            c => out.push(c.as_os_str()),
        }
    }
    if out.as_os_str().is_empty() { p.to_path_buf() } else { out }
}

fn paths_equivalent(a: &Path, b: &Path) -> bool {
    // Compare normalized absolute-ish paths case-insensitively (Windows).
    let na = normalize_lexical(&a.canonicalize().unwrap_or_else(|_| a.to_path_buf()));
    let nb = normalize_lexical(&b.canonicalize().unwrap_or_else(|_| b.to_path_buf()));
    na.to_string_lossy().to_lowercase() == nb.to_string_lossy().to_lowercase()
}

fn is_same_or_inside(child: &Path, parent: &Path) -> bool {
    // True if child == parent or child is inside parent.
    let c = normalize_lexical(&child.canonicalize().unwrap_or_else(|_| child.to_path_buf()));
    let p = normalize_lexical(&parent.canonicalize().unwrap_or_else(|_| parent.to_path_buf()));
    let cs = c.to_string_lossy().to_lowercase();
    let ps = p.to_string_lossy().to_lowercase();
    if cs == ps {
        return true;
    }
    let mut p_sep = ps.clone();
    if !p_sep.ends_with('\\') && !p_sep.ends_with('/') {
        p_sep.push('\\');
    }
    cs.starts_with(&p_sep)
}

fn default_install_path() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var("USERPROFILE")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .map(|s| PathBuf::from(s).join("AppData").join("Local"))
        })
        .unwrap_or_else(|| PathBuf::from("C:\\"));
    base.join("Nebula Station")
}

fn ensure_dir(p: &Path) -> Result<(), String> {
    std::fs::create_dir_all(p).map_err(|e| format!("falha ao criar pasta {}: {e}", p.display()))
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}


fn close_running_in_dir(dir: &Path) {
    let dir_s = dir.to_string_lossy().to_string();
    if dir_s.trim().is_empty() { return; }
    // Kill processes whose executable lives under install_dir (prevents os error 32 on overwrite).
    // Scoped to target dir only; does not touch the installer process.
    let script = format!(
        "$d={}; Get-Process | Where-Object {{ $_.Path -and ($_.Path.StartsWith($d, [System.StringComparison]::OrdinalIgnoreCase)) }} | ForEach-Object {{ try {{ $_.CloseMainWindow() | Out-Null }} catch {{}}; try {{ Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }} catch {{}} }}",
        ps_quote(&dir_s)
    );
    let mut cmd = Command::new("powershell.exe");
    cmd.arg("-NoProfile").arg("-ExecutionPolicy").arg("Bypass").arg("-Command").arg(&script);
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let _ = cmd.status();
}
fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    ensure_dir(dst)?;
    for entry in std::fs::read_dir(src).map_err(|e| format!("falha ao ler {}: {e}", src.display()))? {
        let entry = entry.map_err(|e| format!("falha ao ler entrada: {e}"))?;
        let path = entry.path();
        let name = entry.file_name();
        let name_s = name.to_string_lossy().to_string();
        if name_s.eq_ignore_ascii_case(".git")
            || name_s.eq_ignore_ascii_case("target")
            || name_s.eq_ignore_ascii_case(".installing")
            || name_s.eq_ignore_ascii_case(".installing_tmp")
            || name_s.eq_ignore_ascii_case(".nebula-install-marker")
        {
            continue;
        }
        if name_s.eq_ignore_ascii_case("node_modules") {
            // Preserva node_modules nativos desempacotados (app.asar.unpacked/node_modules).
            // Só pula node_modules de repositório/dev fora do unpacked.
            let inside_unpacked = src
                .components()
                .any(|c| c.as_os_str().to_string_lossy().eq_ignore_ascii_case("app.asar.unpacked"));
            if !inside_unpacked {
                continue;
            }
        }
        let out = dst.join(&name);
        let ft = entry
            .file_type()
            .map_err(|e| format!("falha ao ler tipo {}: {e}", path.display()))?;
        if ft.is_dir() {
            // Skip if this would copy destination into itself or recurse.
            if is_same_or_inside(&out, &path) || is_same_or_inside(&path, &out) || paths_equivalent(&path, &out) {
                continue;
            }
            copy_dir_recursive(&path, &out)?;
        } else if ft.is_file() {
            if let Some(parent) = out.parent() {
                ensure_dir(parent)?;
            }
            std::fs::copy(&path, &out).map_err(|e| {
                format!(
                    "falha ao copiar {} -> {}: {e}",
                    path.display(),
                    out.display()
                )
            })?;
        }
    }
    Ok(())
}

fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

fn run_powershell(script: &str) -> Result<(), String> {
    let mut cmd = Command::new("powershell.exe");
    cmd.arg("-NoProfile")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-Command")
        .arg(script);
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::piped());
    }
    let out = cmd
        .output()
        .map_err(|e| format!("falha ao executar PowerShell: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        Err(if msg.is_empty() {
            format!("PowerShell retornou erro {}", out.status)
        } else {
            msg
        })
    }
}

fn find_embedded_payload() -> Option<(PathBuf, u64, u64)> {
    // Returns (exe_path, payload_offset, payload_len)
    let exe = std::env::current_exe().ok()?;
    let mut f = std::fs::File::open(&exe).ok()?;
    let len = f.metadata().ok()?.len();
    if len < FOOTER_LEN as u64 {
        return None;
    }
    f.seek(SeekFrom::End(-(FOOTER_LEN as i64))).ok()?;
    let mut footer = [0u8; FOOTER_LEN];
    f.read_exact(&mut footer).ok()?;
    let magic = &footer[8..8 + PAYLOAD_MAGIC.len()];
    if magic != PAYLOAD_MAGIC {
        return None;
    }
    let payload_len = u64::from_le_bytes(footer[0..8].try_into().ok()?);
    if payload_len == 0 || payload_len > len - FOOTER_LEN as u64 {
        return None;
    }
    let payload_offset = len - FOOTER_LEN as u64 - payload_len;
    Some((exe, payload_offset, payload_len))
}

fn extract_embedded_payload_to(install_dir: &Path, app: &tauri::AppHandle) -> Result<bool, String> {
    let Some((exe, offset, payload_len)) = find_embedded_payload() else {
        return Ok(false);
    };
    emit(app, 15, "payload", "Extraindo arquivos embutidos do instalador...");
    let stamp = format!("{}-{}", std::process::id(), now_ms());
    let temp_zip = std::env::temp_dir().join(format!("nebula-payload-{}.zip", stamp));
    let temp_extract = std::env::temp_dir().join(format!("nebula-payload-extract-{}", stamp));
    // copy payload bytes out of exe
    {
        let mut src = std::fs::File::open(&exe).map_err(|e| format!("falha ao abrir instalador: {e}"))?;
        src.seek(SeekFrom::Start(offset)).map_err(|e| format!("falha ao ler payload: {e}"))?;
        let mut limited = src.take(payload_len);
        let mut dst = std::fs::File::create(&temp_zip).map_err(|e| format!("falha ao criar zip temporario: {e}"))?;
        std::io::copy(&mut limited, &mut dst).map_err(|e| format!("falha ao copiar payload: {e}"))?;
    }
    emit(app, 35, "extract", "Extraindo payload...");
    let script = format!(
        "$ErrorActionPreference = 'Stop'; $zip = {zip}; $dst = {dst}; if (Test-Path -LiteralPath $dst) {{ Remove-Item -LiteralPath $dst -Recurse -Force -ErrorAction SilentlyContinue }}; $parent = Split-Path -Parent $dst; if (-not (Test-Path -LiteralPath $parent)) {{ New-Item -ItemType Directory -Force -Path $parent | Out-Null }}; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $dst)",
        zip = ps_quote(&temp_zip.to_string_lossy()),
        dst = ps_quote(&temp_extract.to_string_lossy())
    );
    let extract_result = run_powershell(&script);
    let _ = std::fs::remove_file(&temp_zip);
    extract_result?;

    // Preserva dados do usuario em reinstalacao/atualizacao.
    let preserve_data = install_dir.join("data").join("config.json").exists()
        || install_dir.join("data").join("library.json").exists()
        || install_dir.join("data").join("stats.json").exists();
    if preserve_data {
        let payload_data = temp_extract.join("data");
        if payload_data.exists() {
            let _ = std::fs::remove_dir_all(&payload_data);
        }
    }

    emit(app, 55, "copy", "Copiando arquivos para o destino...");
    std::fs::create_dir_all(install_dir).map_err(|e| format!("falha ao criar destino: {e}"))?;
    copy_dir_recursive(&temp_extract, install_dir)?;
    let _ = std::fs::remove_dir_all(&temp_extract);
    emit(app, 75, "extract", "Arquivos extraidos.");
    Ok(true)
}

fn write_launcher_bat(install_dir: &Path) -> Result<PathBuf, String> {
    let bat = install_dir.join("Nebula Station.cmd");
    let content = r#"@echo off
setlocal
set "ROOT=%~dp0"
if exist "%ROOT%Nebula Station.exe" (
  start "" "%ROOT%Nebula Station.exe"
  exit /b 0
)
if exist "%ROOT%PS5Interface.exe" (
  start "" "%ROOT%PS5Interface.exe"
  exit /b 0
)
if exist "%ROOT%nebula-station.exe" (
  start "" "%ROOT%nebula-station.exe"
  exit /b 0
)
where node >nul 2>nul
if %errorlevel%==0 (
  if exist "%ROOT%package.json" (
    pushd "%ROOT%"
    start "" cmd /c "npm start"
    popd
    exit /b 0
  )
)
echo Nebula Station nao foi encontrada nesta pasta.
echo Coloque o executavel (NebulaStation.exe / PS5Interface.exe) ou os arquivos do app aqui.
pause
"#;
    std::fs::write(&bat, content).map_err(|e| format!("falha ao criar launcher: {e}"))?;
    Ok(bat)
}

fn make_shortcut(script_body: &str) -> Result<(), String> {
    run_powershell(script_body)
}

fn create_shortcuts(install_dir: &Path, launcher: &Path, desktop: bool) -> Result<(), String> {
    let start_menu = std::env::var("APPDATA")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(|s| PathBuf::from(s).join("Microsoft\\Windows\\Start Menu\\Programs"))
        .unwrap_or_else(|| {
            PathBuf::from(std::env::var("USERPROFILE").unwrap_or_default())
                .join("AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs")
        });
    let desktop_dir = std::env::var("USERPROFILE")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(|s| PathBuf::from(s).join("Desktop"));

    let mut script = String::new();
    script.push_str("$Wsh = New-Object -ComObject WScript.Shell\n");
    script.push_str(&format!("$start = {}\n", ps_quote(&start_menu.to_string_lossy())));
    script.push_str("New-Item -ItemType Directory -Force -Path $start | Out-Null\n");
    script.push_str("$lnk = $Wsh.CreateShortcut((Join-Path $start 'Nebula Station.lnk'))\n");
    script.push_str(&format!("$lnk.TargetPath = {}\n", ps_quote(&launcher.to_string_lossy())));
    script.push_str(&format!("$lnk.WorkingDirectory = {}\n", ps_quote(&install_dir.to_string_lossy())));
    script.push_str("$lnk.WindowStyle = 1\n");
    script.push_str("$lnk.Description = 'Nebula Station'\n");
    script.push_str("$lnk.Save()\n");

    if desktop {
        if let Some(desk) = desktop_dir {
            script.push_str(&format!("$desk = {}\n", ps_quote(&desk.to_string_lossy())));
            script.push_str("New-Item -ItemType Directory -Force -Path $desk | Out-Null\n");
            script.push_str("$dlnk = $Wsh.CreateShortcut((Join-Path $desk 'Nebula Station.lnk'))\n");
            script.push_str(&format!("$dlnk.TargetPath = {}\n", ps_quote(&launcher.to_string_lossy())));
            script.push_str(&format!("$dlnk.WorkingDirectory = {}\n", ps_quote(&install_dir.to_string_lossy())));
            script.push_str("$dlnk.WindowStyle = 1\n");
            script.push_str("$dlnk.Description = 'Nebula Station'\n");
            script.push_str("$dlnk.Save()\n");
        }
    }
    make_shortcut(&script)
}

fn write_uninstall_registry(install_dir: &Path, launcher: &Path) -> Result<(), String> {
    let uninstall_cmd = format!(
        "cmd.exe /c rmdir /s /q \"{}\"",
        install_dir.to_string_lossy()
    );
    let script = format!(
        r#"$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NebulaStation'
New-Item -Path $key -Force | Out-Null
New-ItemProperty -Path $key -Name 'DisplayName' -Value 'Nebula Station' -PropertyType String -Force | Out-Null
New-ItemProperty -Path $key -Name 'DisplayVersion' -Value '0.10.5' -PropertyType String -Force | Out-Null
New-ItemProperty -Path $key -Name 'Publisher' -Value 'ManjarosV' -PropertyType String -Force | Out-Null
New-ItemProperty -Path $key -Name 'InstallLocation' -Value {install} -PropertyType String -Force | Out-Null
New-ItemProperty -Path $key -Name 'DisplayIcon' -Value {icon} -PropertyType String -Force | Out-Null
New-ItemProperty -Path $key -Name 'UninstallString' -Value {uninstall} -PropertyType String -Force | Out-Null
New-ItemProperty -Path $key -Name 'NoModify' -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $key -Name 'NoRepair' -Value 1 -PropertyType DWord -Force | Out-Null
"#,
        install = ps_quote(&install_dir.to_string_lossy()),
        icon = ps_quote(&launcher.to_string_lossy()),
        uninstall = ps_quote(&uninstall_cmd),
    );
    run_powershell(&script)
}

fn looks_like_app_payload(p: &Path) -> bool {
    p.join("PS5Interface.exe").exists()
        || p.join("NebulaStation.exe").exists()
        || p.join("Nebula Station.exe").exists()
        || p.join("nebula-station.exe").exists()
}

fn is_valid_source(p: &Path, install_dir: &Path) -> bool {
    if !p.exists() || !p.is_dir() {
        return false;
    }
    // never copy a parent that contains install_dir (would recurse) or vice versa
    if is_same_or_inside(install_dir, p) || is_same_or_inside(p, install_dir) {
        return false;
    }
    // Aceita payload/build pronto. Arvore de source (src/package.json) nao e instalavel.
    looks_like_app_payload(p)
}

fn resolve_source_dir(opt: &InstallOptions, install_dir: &Path) -> Option<PathBuf> {
    let usable = |p: &Path| -> bool {
        p.exists()
            && p.is_dir()
            && !paths_equivalent(p, install_dir)
            && !is_same_or_inside(p, install_dir)
            && !is_same_or_inside(install_dir, p)
            && looks_like_app_payload(p)
    };
    // 1) explicit
    if let Some(s) = opt.source_dir.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(s);
        if usable(&p) {
            return Some(p);
        }
    }
    // 2) env
    if let Ok(s) = std::env::var("NEBULA_SOURCE_DIR") {
        let t = s.trim();
        if !t.is_empty() {
            let p = PathBuf::from(t);
            if usable(&p) {
                return Some(p);
            }
        }
    }
    // 3) relative to current exe: look for a sibling NebulaStation payload
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidates = [
                dir.join("NebulaStation"),
                dir.join("payload"),
                dir.join("..").join("NebulaStation"),
                dir.join("..").join("..").join("NebulaStation"),
            ];
            for c in candidates {
                if is_valid_source(&c, install_dir) {
                    return Some(c);
                }
            }
        }
    }
    // 4) cwd
    if let Ok(cwd) = std::env::current_dir() {
        let candidates = [cwd.join("NebulaStation"), cwd.join("..").join("NebulaStation"), cwd.clone()];
        for c in candidates {
            if is_valid_source(&c, install_dir) {
                return Some(c);
            }
        }
    }
    // 5) instalações existentes conhecidas (reinstalação/registro a partir do app já presente)
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let base = PathBuf::from(&local);
        let known = [
            base.join("Programs").join("NebulaStation"),
            base.join("Programs").join("Nebula Station"),
            base.join("Nebula Station"),
            base.join("NebulaStation"),
        ];
        for c in known {
            if is_valid_source(&c, install_dir) {
                return Some(c);
            }
        }
    }
    if let Ok(pf) = std::env::var("ProgramFiles") {
        let c = PathBuf::from(&pf).join("Nebula Station");
        if is_valid_source(&c, install_dir) {
            return Some(c);
        }
    }
    None
}

fn resolve_launch_target(install_dir: &Path) -> Option<PathBuf> {
    let candidates = [
        install_dir.join("PS5Interface.exe"),
        install_dir.join("NebulaStation.exe"),
        install_dir.join("Nebula Station.exe"),
        install_dir.join("nebula-station.exe"),
    ];
    for c in candidates {
        if c.is_file() {
            return Some(c);
        }
    }
    // shallow scan: sometimes payload extracted into a single subfolder
    if let Ok(entries) = std::fs::read_dir(install_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                for name in ["PS5Interface.exe", "NebulaStation.exe", "Nebula Station.exe", "nebula-station.exe"] {
                    let c = p.join(name);
                    if c.is_file() { return Some(c); }
                }
            }
        }
    }
    None
}

fn candidate_install_dirs(preferred: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    let mut push = |p: PathBuf| {
        if p.as_os_str().is_empty() { return; }
        if !out.iter().any(|x| paths_equivalent(x, &p)) { out.push(p); }
    };
    push(preferred.to_path_buf());
    push(default_install_path());
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let base = PathBuf::from(&local);
        push(base.join("Nebula Station"));
        push(base.join("NebulaStation"));
        push(base.join("Programs").join("Nebula Station"));
    }
    if let Ok(pf) = std::env::var("ProgramFiles") {
        push(PathBuf::from(&pf).join("Nebula Station"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            push(parent.to_path_buf());
            push(parent.join("Nebula Station"));
        }
    }
    out
}

fn launch_target(target: &Path) -> Result<(), String> {
    let ext = target
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext == "cmd" || ext == "bat" {
        let mut cmd = Command::new("cmd.exe");
        cmd.arg("/C")
            .arg("start")
            .arg("")
            .arg(target);
        if let Some(parent) = target.parent() {
            cmd.current_dir(parent);
        }
        cmd.stdin(Stdio::null());
        cmd.stdout(Stdio::null());
        cmd.stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.spawn().map_err(|e| format!("falha ao iniciar launcher: {e}"))?;
        return Ok(());
    }

    let mut cmd = Command::new(target);
    if let Some(parent) = target.parent() {
        cmd.current_dir(parent);
    }
    cmd.stdin(Stdio::null());
    cmd.stdout(Stdio::null());
    cmd.stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.spawn().map_err(|e| format!("falha ao iniciar app: {e}"))?;
    Ok(())
}

#[tauri::command]
fn get_default_install_path() -> String {
    default_install_path().to_string_lossy().to_string()
}

#[tauri::command]
async fn launch_nebula(app: tauri::AppHandle, install_dir: Option<String>) -> Result<String, String> {
    let preferred = install_dir
        .as_ref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_install_path);

    let mut tried: Vec<String> = Vec::new();
    for dir in candidate_install_dirs(&preferred) {
        tried.push(dir.to_string_lossy().to_string());
        if let Some(target) = resolve_launch_target(&dir) {
            launch_target(&target)?;
            std::thread::sleep(std::time::Duration::from_millis(400));
            app.exit(0);
            return Ok(target.to_string_lossy().to_string());
        }
    }

    // last resort: look for PS5Interface.exe next to the installer exe itself
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            for name in ["PS5Interface.exe", "NebulaStation.exe", "Nebula Station.exe"] {
                let c = parent.join(name);
                if c.is_file() {
                    launch_target(&c)?;
                    std::thread::sleep(std::time::Duration::from_millis(400));
                    app.exit(0);
                    return Ok(c.to_string_lossy().to_string());
                }
            }
        }
    }

    Err(format!(
        "Nebula Station nao encontrada. Locais verificados: {}. Reinstale usando este instalador.",
        tried.join(" | ")
    ))
}

#[tauri::command]
async fn install_nebula(app: tauri::AppHandle, options: Option<InstallOptions>) -> Result<String, String> {
    let opts = options.unwrap_or_default();
    let install_dir = opts
        .install_path
        .as_ref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_install_path);

    emit(&app, 2, "prepare", "Preparando instalacao...");
    ensure_dir(&install_dir)?;

    // clean stale marker from older installer versions
    let _ = std::fs::remove_file(install_dir.join(".installing"));
    let _ = std::fs::remove_file(install_dir.join(".installing_tmp"));
    let _ = std::fs::remove_file(install_dir.join(".nebula-install-marker"));

    // close running app instances that lock files in target dir (fix os error 32 on overwrite)
    emit(&app, 3, "prepare", "Fechando instancias em execucao...");
    close_running_in_dir(&install_dir);
    std::thread::sleep(std::time::Duration::from_millis(600));

    // 1) Prefer embedded payload bundled inside this installer exe.
    let embedded_used = extract_embedded_payload_to(&install_dir, &app)?;
    if !embedded_used {
        emit(&app, 10, "source", "Localizando arquivos do Nebula Station...");
        // Prioridade: source explicita/env > fallback legado (dev). Sem payload embutido.
        let explicit_source = opts
            .source_dir
            .as_ref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .filter(|p| is_valid_source(p, &install_dir))
            .or_else(|| {
                std::env::var("NEBULA_SOURCE_DIR")
                    .ok()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .map(PathBuf::from)
                    .filter(|p| is_valid_source(p, &install_dir))
            });

        let source = explicit_source.or_else(|| resolve_source_dir(&opts, &install_dir));
        if let Some(src) = source {
            let overlaps = paths_equivalent(&src, &install_dir)
                || is_same_or_inside(&install_dir, &src)
                || is_same_or_inside(&src, &install_dir);
            if overlaps {
                emit(&app, 72, "source", "Origem ja e o destino; nenhum arquivo copiado.");
            } else {
                emit(&app, 20, "copy", "Copiando arquivos...");
                let marker = std::env::temp_dir().join(format!(
                    "nebula-install-{}.marker",
                    std::process::id()
                ));
                let _ = std::fs::write(&marker, now_ms().to_string());
                let copy_result = copy_dir_recursive(&src, &install_dir);
                let _ = std::fs::remove_file(&marker);
                copy_result?;
                emit(&app, 72, "copy", "Arquivos copiados.");
            }
        } else if looks_like_app_payload(&install_dir) {
            emit(&app, 72, "source", "Instalacao existente detectada; atalhos/registro serao atualizados.");
        } else {
            return Err("Instalador sem payload embutido e nenhum app do Nebula Station foi encontrado nesta máquina. Baixe o instalador completo (com payload) ou aponte NEBULA_SOURCE_DIR para a pasta do app.".to_string());
        }
    }

    emit(&app, 80, "launcher", "Preparando atalho...");
    // Nao criar/usar .cmd como launcher principal (abre janela de console).
    let _ = std::fs::remove_file(install_dir.join("Nebula Station.cmd"));
    let launcher = resolve_launch_target(&install_dir).unwrap_or_else(|| install_dir.join("PS5Interface.exe"));

    emit(&app, 88, "shortcuts", "Criando atalhos...");
    let desktop = opts.create_desktop_shortcut.unwrap_or(true);
    if let Err(e) = create_shortcuts(&install_dir, &launcher, desktop) {
        emit(&app, 90, "shortcuts", &format!("Aviso: atalho nao criado ({e})"));
    }

    emit(&app, 94, "registry", "Registrando no Windows...");
    let _ = write_uninstall_registry(&install_dir, &launcher);

    emit(&app, 98, "finish", "Finalizando...");
    // Launch é explícito (botão no passo final). Não auto-abrir aqui.

    emit(&app, 100, "done", "Instalacao concluida.");
    Ok(install_dir.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![install_nebula, launch_nebula, get_default_install_path])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
