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
const GITHUB_REPO: &str = "ManjarosV/nebula-station";
const GITHUB_RELEASES_LATEST: &str = "https://api.github.com/repos/ManjarosV/nebula-station/releases/latest";
const GITHUB_RELEASES: &str = "https://api.github.com/repos/ManjarosV/nebula-station/releases?per_page=10";

#[derive(Clone, Serialize)]
struct InstallProgress {
    phase: String,
    progress: u8,
    message: String,
}

#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstallConfig {
    install_path: String,
    create_desktop_shortcut: bool,
    launch_after_install: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InstallResult {
    ok: bool,
    install_dir: String,
    message: String,
}

fn emit(app: &tauri::AppHandle, progress: u8, phase: &str, message: impl Into<String>) {
    let _ = app.emit(
        "install:progress",
        InstallProgress {
            phase: phase.to_string(),
            progress,
            message: message.into(),
        },
    );
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn kill_running_nebula() {
    #[cfg(windows)]
    {
        let mut cmd = Command::new("taskkill");
        cmd.args(["/IM", "Nebula Station.exe", "/F", "/T"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.status();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(8);
        loop {
            let mut q = Command::new("tasklist");
            q.args(["/FI", "IMAGENAME eq Nebula Station.exe", "/FO", "CSV", "/NH"])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null());
            #[cfg(windows)]
            q.creation_flags(CREATE_NO_WINDOW);
            let out = q.output().ok();
            let running = out
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .map(|s| s.to_lowercase().contains("nebula station.exe"))
                .unwrap_or(false);
            if !running || std::time::Instant::now() >= deadline {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
    }
    #[cfg(not(windows))]
    {
        // best-effort: kill running AppImage/process named like nebula
        let _ = Command::new("pkill").args(["-f", "Nebula Station"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
        let _ = Command::new("pkill").args(["-f", "nebula-station"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
}

fn command_exists(name: &str) -> bool {
    #[cfg(windows)]
    {
        let mut cmd = Command::new("where");
        cmd.arg(name).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        cmd.creation_flags(CREATE_NO_WINDOW);
        return cmd.status().map(|s| s.success()).unwrap_or(false);
    }
    #[cfg(not(windows))]
    {
        return Command::new("sh")
            .args(["-lc", &format!("command -v {} >/dev/null 2>&1", name)])
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .status().map(|s| s.success()).unwrap_or(false);
    }
}

fn run_cmd(program: &str, args: &[&str]) -> Result<(), String> {
    let mut cmd = Command::new(program);
    cmd.args(args).stdin(Stdio::null());
    let status = cmd.status().map_err(|e| format!("falha ao executar {program}: {e}"))?;
    if status.success() { return Ok(()); }
    Err(format!("{program} retornou erro ({status})"))
}

fn run_cmd_output(program: &str, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new(program);
    cmd.args(args).stdin(Stdio::null());
    let out = cmd.output().map_err(|e| format!("falha ao executar {program}: {e}"))?;
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).trim().to_string());
    }
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if !stderr.is_empty() { return Err(format!("{program}: {stderr}")); }
    Err(format!("{program} retornou erro"))
}

fn is_root() -> bool {
    #[cfg(unix)]
    {
        std::process::Command::new("id").arg("-u").output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim() == "0")
            .unwrap_or(false)
    }
    #[cfg(not(unix))]
    { false }
}

fn run_privileged(script: &str) -> Result<(), String> {
    if is_root() {
        return run_cmd("sh", &["-lc", script]);
    }
    if command_exists("pkexec") {
        return run_cmd("pkexec", &["sh", "-lc", script]);
    }
    if command_exists("sudo") {
        return run_cmd("sudo", &["sh", "-lc", script]);
    }
    Err("é necessário privilégio de administrador (instale pkexec/polkit ou sudo)".to_string())
}

fn shell_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\"'\"'"))
}

fn detect_linux_package_manager() -> String {
    // Prefer the native one for the distro.
    let os_release = std::fs::read_to_string("/etc/os-release")
        .or_else(|_| std::fs::read_to_string("/usr/lib/os-release"))
        .unwrap_or_default()
        .to_lowercase();
    let id_like = os_release.clone();
    let is_arch = id_like.contains("arch") || id_like.contains("manjaro") || id_like.contains("endeavouros") || command_exists("pacman");
    let is_deb = id_like.contains("debian") || id_like.contains("ubuntu") || id_like.contains("linuxmint") || id_like.contains("pop") || command_exists("apt-get");
    let _is_rpm = id_like.contains("fedora") || id_like.contains("rhel") || id_like.contains("suse") || command_exists("dnf") || command_exists("zypper") || command_exists("rpm");

    if is_arch && command_exists("pacman") { return "pacman".into(); }
    if is_deb && command_exists("apt-get") { return "apt".into(); }
    if command_exists("dnf") { return "dnf".into(); }
    if command_exists("zypper") { return "zypper".into(); }
    if command_exists("rpm") { return "rpm".into(); }
    if command_exists("pacman") { return "pacman".into(); }
    "unknown".into()
}

#[derive(Clone, Serialize, Debug)]
struct LinuxInstallPlan {
    pkg_manager: String,
    distro: String,
}

fn detect_linux_plan() -> LinuxInstallPlan {
    let distro = std::fs::read_to_string("/etc/os-release")
        .ok()
        .and_then(|c| {
            c.lines().find(|l| l.starts_with("PRETTY_NAME=")).map(|l| {
                l.trim_start_matches("PRETTY_NAME=").trim().trim_matches('"').trim_matches('\'').to_string()
            })
        })
        .unwrap_or_else(|| "Linux".to_string());
    LinuxInstallPlan { pkg_manager: detect_linux_package_manager(), distro }
}

fn ensure_fuse_if_needed(app: &tauri::AppHandle, plan: &LinuxInstallPlan) -> Result<(), String> {
    let pm = plan.pkg_manager.as_str();
    let mut missing: Vec<&str> = Vec::new();
    if pm == "pacman" {
        if !Path::new("/usr/lib/libfuse.so.2").exists() && !Path::new("/usr/lib64/libfuse.so.2").exists() {
            missing.push("fuse2");
        }
    } else if pm == "apt" {
        // libfuse2 is common requirement for AppImage; try to ensure availability, but don't hard-fail detection
        // We'll attempt install only if running as root/privileged possible later when installing appimage? keep simple.
    }

    if missing.is_empty() {
        emit(app, 15, "deps", "Dependências OK.");
        return Ok(());
    }

    let missing_list = missing.join(" ");
    emit(app, 16, "deps", format!("Instalando dependências: {missing_list}..."));
    let script = match pm {
        "pacman" => format!("pacman -S --needed --noconfirm {}", missing.join(" ")),
        "apt" => format!("apt-get update && apt-get install -y {}", missing.join(" ")),
        "dnf" => format!("dnf install -y {}", missing.join(" ")),
        "zypper" => format!("zypper --non-interactive install {}", missing.join(" ")),
        _ => String::new(),
    };
    if script.is_empty() { return Ok(()); }
    run_privileged(&script).map_err(|e| format!("falha ao instalar dependências ({missing_list}): {e}"))?;
    emit(app, 22, "deps", "Dependências instaladas.");
    Ok(())
}

fn is_linux_payload_name(name: &str) -> bool {
    let n = name.to_lowercase();
    n.ends_with(".appimage") || n.ends_with(".pacman") || n.contains(".pkg.tar") || n.ends_with(".deb") || n.ends_with(".rpm")
}

fn pick_linux_asset(assets: &[ReleaseAsset]) -> Option<ReleaseAsset> {
    // Prefer AppImage as universal fallback; but if pacman system and pacman asset exists, prefer pacman.
    let plan = detect_linux_plan();
    let prefer_pacman = plan.pkg_manager == "pacman";
    let prefer_deb = plan.pkg_manager == "apt";
    let prefer_rpm = plan.pkg_manager == "dnf" || plan.pkg_manager == "zypper" || plan.pkg_manager == "rpm";
    let mut best: Option<(i32, ReleaseAsset)> = None;
    for a in assets {
        let n = a.name.to_lowercase();
        if !is_linux_payload_name(&n) { continue; }
        if n.contains("setup") || n.contains("installer") { continue; }
        // skip blockmaps/signatures
        if n.ends_with(".blockmap") || n.ends_with(".yml") || n.ends_with(".yaml") || n.ends_with(".sig") { continue; }
        let mut score = 0i32;
        if n.contains("nebula") { score += 5; }
        if n.ends_with(".appimage") { score += 50; }
        if n.ends_with(".pacman") || n.contains(".pkg.tar") { score += if prefer_pacman { 90 } else { 30 }; }
        if n.ends_with(".deb") { score += if prefer_deb { 80 } else { 20 }; }
        if n.ends_with(".rpm") { score += if prefer_rpm { 80 } else { 20 }; }
        // prefer x86_64/amd64/x64
        if n.contains("x86_64") || n.contains("amd64") || n.contains("x64") { score += 5; }
        let better = match &best { Some((bs, _)) => score > *bs, None => true };
        if better { best = Some((score, a.clone())); }
    }
    best.map(|(_, a)| a)
}

#[derive(Clone, Debug)]
struct ReleaseAsset { name: String, url: String }

fn parse_release_assets(body: &str) -> (String, Vec<ReleaseAsset>) {
    let v: serde_json::Value = match serde_json::from_str(body) { Ok(v) => v, Err(_) => return (String::new(), Vec::new()) };
    let tag = v.get("tag_name").and_then(|x| x.as_str()).unwrap_or("").to_string();
    let mut out = Vec::new();
    if let Some(arr) = v.get("assets").and_then(|x| x.as_array()) {
        for a in arr {
            let name = a.get("name").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let url = a.get("browser_download_url").and_then(|x| x.as_str()).unwrap_or("").to_string();
            if !name.is_empty() && !url.is_empty() { out.push(ReleaseAsset { name, url }); }
        }
    }
    (tag, out)
}

fn http_get_text(url: &str) -> Result<String, String> {
    // use curl (available on most linux) or wget
    if command_exists("curl") {
        let out = Command::new("curl")
            .args(["-fsSL", "-H", "Accept: application/vnd.github+json", "-H", "User-Agent: nebula-installer", url])
            .stdin(Stdio::null())
            .output()
            .map_err(|e| format!("falha ao executar curl: {e}"))?;
        if out.status.success() { return Ok(String::from_utf8_lossy(&out.stdout).to_string()); }
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    if command_exists("wget") {
        let out = Command::new("wget")
            .args(["-qO-", "--header=Accept: application/vnd.github+json", "--header=User-Agent: nebula-installer", url])
            .stdin(Stdio::null())
            .output()
            .map_err(|e| format!("falha ao executar wget: {e}"))?;
        if out.status.success() { return Ok(String::from_utf8_lossy(&out.stdout).to_string()); }
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Err("nem curl nem wget encontrados para baixar da internet".into())
}

fn http_download(url: &str, dest: &Path, app: &tauri::AppHandle) -> Result<(), String> {
    let tmp = dest.with_extension("download");
    let _ = std::fs::remove_file(&tmp);
    // Heartbeat so the UI progress bar moves during the (blocking) download.
    let (tx, rx) = std::sync::mpsc::channel::<bool>();
    let app_h = app.clone();
    let hb = std::thread::spawn(move || {
        let mut p: u8 = 10;
        loop {
            if rx.recv_timeout(std::time::Duration::from_millis(900)).is_ok() { break; }
            if p < 70 { p = (p + 3).min(70); }
            emit(&app_h, p, "downloading", format!("Baixando o Nebula Station... {}%", p));
        }
    });

    let status = if command_exists("curl") {
        Command::new("curl")
            .args(["-fL", "--retry", "3", "-o"])
            .arg(&tmp)
            .arg(url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| format!("falha ao executar curl: {e}"))
    } else if command_exists("wget") {
        Command::new("wget")
            .arg("-q")
            .arg("-O")
            .arg(&tmp)
            .arg(url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| format!("falha ao executar wget: {e}"))
    } else {
        Err("nem curl nem wget encontrados para baixar da internet".into())
    };

    let _ = tx.send(true);
    let _ = hb.join();

    let status = status?;
    if !status.success() {
        let _ = std::fs::remove_file(&tmp);
        return Err("falha ao baixar o pacote da release".into());
    }
    let _ = std::fs::remove_file(dest);
    std::fs::rename(&tmp, dest).map_err(|e| format!("falha ao salvar download: {e}"))?;
    emit(app, 72, "downloaded", "Download concluído.");
    Ok(())
}

fn cache_dir() -> PathBuf {
    let base = std::env::var_os("XDG_CACHE_HOME").map(PathBuf::from).unwrap_or_else(|| home_dir().join(".cache"));
    let dir = base.join("nebula-station-installer");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn find_local_payload() -> Option<(PathBuf, String)> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(p) = exe.parent() { dirs.push(p.to_path_buf()); }
    }
    if let Ok(cwd) = std::env::current_dir() { dirs.push(cwd); }
    dirs.push(home_dir().join("Downloads"));
    dirs.push(home_dir().join("Desktop"));
    dirs.push(cache_dir());
    let mut best: Option<(i64, PathBuf, String)> = None;
    for dir in dirs {
        let entries = match std::fs::read_dir(&dir) { Ok(e) => e, Err(_) => continue };
        for ent in entries.flatten() {
            let p = ent.path();
            if !p.is_file() { continue; }
            let name = p.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            let lower = name.to_lowercase();
            if !is_linux_payload_name(&lower) { continue; }
            if lower.contains("setup") || lower.contains("installer") { continue; }
            let mut score: i64 = 0;
            if lower.contains("nebula") { score += 10; }
            if lower.ends_with(".appimage") { score += 40; }
            if lower.ends_with(".pacman") || lower.contains(".pkg.tar") { score += 35; }
            if lower.ends_with(".deb") { score += 30; }
            if lower.ends_with(".rpm") { score += 30; }
            // prefer non-tiny
            if let Ok(m) = p.metadata() { if m.len() > 1_000_000 { score += 20; } }
            // prefer canonical name
            if lower.contains("x86_64") || lower.contains("x64") { score += 2; }
            let better = match &best { Some((bs, _, _)) => score > *bs, None => true };
            if better { best = Some((score, p.clone(), name)); }
        }
    }
    best.map(|(_, p, n)| (p, n))
}

fn download_linux_payload(app: &tauri::AppHandle) -> Result<(PathBuf, String), String> {
    emit(app, 5, "downloading", "Buscando release do Nebula Station no GitHub...");
    // 1) latest release
    if let Ok(body) = http_get_text(GITHUB_RELEASES_LATEST) {
        let (tag, assets) = parse_release_assets(&body);
        if let Some(asset) = pick_linux_asset(&assets) {
            return download_asset(app, &tag, &asset);
        }
        let _ = tag;
    }
    // 2) scan recent releases for one that has a linux asset (handles case where latest is windows-only, e.g. v1.0.0)
    if let Ok(body) = http_get_text(GITHUB_RELEASES) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&body) {
            if let Some(arr) = v.as_array() {
                for rel in arr {
                    let tag = rel.get("tag_name").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    let assets_val = rel.get("assets").cloned().unwrap_or(serde_json::Value::Null);
                    let fake = serde_json::json!({"tag_name": tag, "assets": assets_val}).to_string();
                    let (_t2, assets) = parse_release_assets(&fake);
                    if let Some(asset) = pick_linux_asset(&assets) {
                        emit(app, 7, "downloading", format!("Usando release {} (latest sem pacote Linux).", tag));
                        return download_asset(app, &tag, &asset);
                    }
                }
            }
        }
    }
    Err("não encontrei um pacote Linux (.AppImage/.pacman/.deb/.rpm) nas releases do GitHub. Verifique a conexão ou publique os assets Linux na release.".into())
}

fn download_asset(app: &tauri::AppHandle, tag: &str, asset: &ReleaseAsset) -> Result<(PathBuf, String), String> {
    let dest = cache_dir().join(&asset.name);
    if dest.is_file() {
        if let Ok(m) = dest.metadata() {
            if m.len() > 1_000_000 {
                emit(app, 25, "downloading", format!("Usando pacote já baixado: {}", asset.name));
                return Ok((dest, asset.name.clone()));
            }
        }
    }
    emit(app, 8, "downloading", format!("Baixando {} {}...", asset.name, if tag.is_empty() { "".into() } else { format!("({tag})") }));
    http_download(&asset.url, &dest, app)?;
    let size = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    if size < 1_000_000 {
        let _ = std::fs::remove_file(&dest);
        return Err("download incompleto (arquivo muito pequeno)".into());
    }
    emit(app, 30, "downloading", format!("Download concluído: {}", asset.name));
    Ok((dest, asset.name.clone()))
}

fn ensure_linux_payload(app: &tauri::AppHandle) -> Result<(PathBuf, String), String> {
    if let Some((p, n)) = find_local_payload() {
        emit(app, 8, "analyzing", format!("Pacote local encontrado: {}", n));
        return Ok((p, n));
    }
    download_linux_payload(app)
}

fn install_appimage(app: &tauri::AppHandle, payload: &Path, install_dir: &Path) -> Result<PathBuf, String> {
    std::fs::create_dir_all(install_dir).map_err(|e| format!("falha ao criar diretório de instalação: {e}"))?;
    let target = install_dir.join("Nebula-Station.AppImage");
    emit(app, 60, "installing", "Copiando AppImage...");
    std::fs::copy(payload, &target).map_err(|e| format!("falha ao copiar AppImage: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = std::fs::metadata(&target).map_err(|e| e.to_string())?.permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(&target, perms).map_err(|e| e.to_string())?;
    }
    Ok(target)
}

fn install_native_package(app: &tauri::AppHandle, payload: &Path, plan: &LinuxInstallPlan) -> Result<PathBuf, String> {
    let p = payload.to_string_lossy().to_string();
    let pq = shell_quote(&p);
    emit(app, 60, "installing", format!("Instalando pacote ({})...", plan.pkg_manager));
    let script = match plan.pkg_manager.as_str() {
        "pacman" => format!("pacman -U --noconfirm {pq}"),
        "apt" => format!("apt-get install -y {pq}"),
        "dnf" => format!("dnf install -y {pq}"),
        "zypper" => format!("zypper --non-interactive install --allow-unsigned-rpm {pq}"),
        "rpm" => format!("rpm -Uvh --replacepkgs {pq}"),
        _ => return Err("gerenciador de pacotes não suportado para pacote nativo; use o .AppImage".into()),
    };
    run_privileged(&script).map_err(|e| format!("falha ao instalar pacote: {e}"))?;
    // best-effort locate installed binary
    let bin = which("nebula-station").or_else(|| which("Nebula-Station")).unwrap_or_else(|| PathBuf::from("/usr/bin/nebula-station"));
    Ok(bin)
}

fn which(name: &str) -> Option<PathBuf> {
    let out = Command::new("sh").args(["-lc", &format!("command -v {} 2>/dev/null", name)]).stdin(Stdio::null()).output().ok()?;
    if !out.status.success() { return None; }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if s.is_empty() { None } else { Some(PathBuf::from(s)) }
}

fn write_desktop_entry(app_name: &str, exec: &str, icon: Option<&str>) -> Result<PathBuf, String> {
    let apps_dir = home_dir().join(".local/share/applications");
    std::fs::create_dir_all(&apps_dir).map_err(|e| format!("falha ao criar dir de aplicações: {e}"))?;
    let desktop_path = apps_dir.join("nebula-station.desktop");
    let icon_line = icon.map(|i| format!("Icon={i}\n")).unwrap_or_default();
    let content = format!("[Desktop Entry]\nType=Application\nName={app_name}\nExec={exec}\n{icon_line}Terminal=false\nCategories=Game;\nStartupNotify=true\n");
    std::fs::write(&desktop_path, content).map_err(|e| format!("falha ao criar atalho: {e}"))?;
    let _ = Command::new("update-desktop-database").arg(&apps_dir).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
    Ok(desktop_path)
}

fn install_nebula_linux(app: &tauri::AppHandle, config: &InstallConfig) -> Result<InstallResult, String> {
    emit(app, 2, "analyzing", "Analisando sistema Linux...");
    let plan = detect_linux_plan();
    emit(app, 4, "analyzing", format!("Sistema: {} ({})", plan.distro, plan.pkg_manager));

    let (payload, payload_name) = ensure_linux_payload(app)?;
    emit(app, 32, "analyzing", format!("Pacote: {}", payload_name));

    // ensure fuse2 for AppImage on arch
    let lower = payload_name.to_lowercase();
    let is_appimage = lower.ends_with(".appimage");
    if is_appimage {
        let _ = ensure_fuse_if_needed(app, &plan);
    }

    kill_running_nebula();
    emit(app, 45, "installing", "Preparando instalação...");

    let install_dir = if config.install_path.trim().is_empty() {
        home_dir().join(".local/share/NebulaStation")
    } else {
        PathBuf::from(config.install_path.trim())
    };

    let (launch_target, msg_kind) = if is_appimage {
        let target = install_appimage(app, &payload, &install_dir)?;
        (target, "AppImage")
    } else {
        let bin = install_native_package(app, &payload, &plan)?;
        (bin, "pacote nativo")
    };

    emit(app, 85, "finalizing", "Criando atalho no menu...");
    let exec = shell_quote(&launch_target.to_string_lossy());
    let _ = write_desktop_entry("Nebula Station", &exec, None);

    // also create a convenience symlink in ~/.local/bin
    let local_bin = home_dir().join(".local/bin");
    let _ = std::fs::create_dir_all(&local_bin);
    let link = local_bin.join("nebula-station");
    let _ = std::fs::remove_file(&link);
    #[cfg(unix)]
    { let _ = std::os::unix::fs::symlink(&launch_target, &link); }

    if config.create_desktop_shortcut {
        // best-effort copy desktop file to Desktop
        let desktop = home_dir().join("Desktop");
        if desktop.is_dir() {
            let src = home_dir().join(".local/share/applications/nebula-station.desktop");
            let dst = desktop.join("nebula-station.desktop");
            if src.exists() { let _ = std::fs::copy(&src, &dst); #[cfg(unix)] {
                use std::os::unix::fs::PermissionsExt;
                if let Ok(m)=std::fs::metadata(&dst){ let mut p=m.permissions(); p.set_mode(0o755); let _=std::fs::set_permissions(&dst,p);} }
            }
        }
    }

    // persist install dir hint
    let state_dir = home_dir().join(".local/share/nebula-station-installer");
    let _ = std::fs::create_dir_all(&state_dir);
    let _ = std::fs::write(state_dir.join("install_path.txt"), launch_target.to_string_lossy().as_bytes());

    emit(app, 100, "done", "Instalação concluída.");
    Ok(InstallResult {
        ok: true,
        install_dir: launch_target.to_string_lossy().to_string(),
        message: format!("Nebula Station instalado ({msg_kind})."),
    })
}

#[tauri::command]
fn close_app(window: tauri::Window) {
    let _ = window.destroy();
}

#[tauri::command]
fn install_nebula(app: tauri::AppHandle, options: InstallConfig) -> Result<InstallResult, String> {
    #[cfg(target_os = "linux")]
    {
        return install_nebula_linux(&app, &options);
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, options);
        Err("Este instalador automático foi configurado para Linux neste build.".into())
    }
}

#[tauri::command]
fn launch_nebula(install_dir: Option<String>) -> Result<String, String> {
    let target = if let Some(p) = install_dir.filter(|s| !s.trim().is_empty()) {
        PathBuf::from(p)
    } else {
        // read persisted
        let state = home_dir().join(".local/share/nebula-station-installer/install_path.txt");
        if let Ok(s) = std::fs::read_to_string(&state) {
            let t = s.trim().to_string();
            if !t.is_empty() { PathBuf::from(t) } else { PathBuf::new() }
        } else { PathBuf::new() }
    };

    let target = if target.as_os_str().is_empty() {
        which("nebula-station").or_else(|| which("Nebula-Station")).unwrap_or_else(|| home_dir().join(".local/share/NebulaStation/Nebula-Station.AppImage"))
    } else { target };

    if !target.exists() && which(target.to_string_lossy().as_ref()).is_none() {
        return Err(format!("Executável não encontrado: {}", target.display()));
    }

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let mut cmd = Command::new(&target);
        cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        let _ = cmd.process_group(0);
        cmd.spawn().map_err(|e| format!("falha ao iniciar: {e}"))?;
    }
    #[cfg(not(unix))]
    {
        Command::new(&target).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| format!("falha ao iniciar: {e}"))?;
    }
    Ok("ok".into())
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![install_nebula, launch_nebula, close_app])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
