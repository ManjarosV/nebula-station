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
const REPO_OWNER: &str = "ManjarosV";
const REPO_NAME: &str = "nebula-station";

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
    let _ = app.emit("install:progress", ProgressPayload { percent, phase, message });
}

fn normalize_lexical(p: &Path) -> PathBuf {
    use std::path::Component;
    let mut out = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => { out.pop(); }
            c => out.push(c.as_os_str()),
        }
    }
    if out.as_os_str().is_empty() { p.to_path_buf() } else { out }
}

fn paths_equivalent(a: &Path, b: &Path) -> bool {
    let na = normalize_lexical(&a.canonicalize().unwrap_or_else(|_| a.to_path_buf()));
    let nb = normalize_lexical(&b.canonicalize().unwrap_or_else(|_| b.to_path_buf()));
    #[cfg(windows)]
    { return na.to_string_lossy().to_lowercase() == nb.to_string_lossy().to_lowercase(); }
    #[cfg(not(windows))]
    { na == nb }
}

fn is_same_or_inside(child: &Path, parent: &Path) -> bool {
    let c = normalize_lexical(&child.canonicalize().unwrap_or_else(|_| child.to_path_buf()));
    let p = normalize_lexical(&parent.canonicalize().unwrap_or_else(|_| parent.to_path_buf()));
    if c == p { return true; }
    #[cfg(windows)]
    {
        let cs = c.to_string_lossy().to_lowercase();
        let mut ps = p.to_string_lossy().to_lowercase();
        if !ps.ends_with('\\') && !ps.ends_with('/') { ps.push('\\'); }
        return cs.starts_with(&ps);
    }
    #[cfg(not(windows))]
    {
        return c.starts_with(&p);
    }
}

fn default_install_path() -> PathBuf {
    #[cfg(windows)]
    {
        let base = std::env::var("LOCALAPPDATA").ok().filter(|s| !s.trim().is_empty()).map(PathBuf::from)
            .or_else(|| std::env::var("USERPROFILE").ok().filter(|s| !s.trim().is_empty()).map(|s| PathBuf::from(s).join("AppData").join("Local")))
            .unwrap_or_else(|| PathBuf::from("C:\\"));
        return base.join("Nebula Station");
    }
    #[cfg(not(windows))]
    {
        let base = std::env::var("XDG_DATA_HOME").ok().filter(|s| !s.trim().is_empty()).map(PathBuf::from)
            .or_else(|| std::env::var("HOME").ok().map(|h| PathBuf::from(h).join(".local").join("share")))
            .unwrap_or_else(|| PathBuf::from("/tmp"));
        base.join("NebulaStation")
    }
}

fn ensure_dir(p: &Path) -> Result<(), String> {
    std::fs::create_dir_all(p).map_err(|e| format!("falha ao criar pasta {}: {e}", p.display()))
}

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

fn close_running_in_dir(dir: &Path) {
    let dir_s = dir.to_string_lossy().to_string();
    if dir_s.trim().is_empty() { return; }
    #[cfg(windows)]
    {
        let script = format!(
            "$d={}; Get-Process | Where-Object {{ $_.Path -and ($_.Path.StartsWith($d, [System.StringComparison]::OrdinalIgnoreCase)) }} | ForEach-Object {{ try {{ $_.CloseMainWindow() | Out-Null }} catch {{}}; try {{ Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }} catch {{}} }}",
            ps_quote(&dir_s)
        );
        let mut cmd = Command::new("powershell.exe");
        cmd.arg("-NoProfile").arg("-ExecutionPolicy").arg("Bypass").arg("-Command").arg(&script);
        cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.status();
    }
    #[cfg(not(windows))]
    {
        // Best-effort: kill processes running from inside install dir
        let script = format!(
            "for p in /proc/[0-9]*/exe; do t=$(readlink -f \"$p\" 2>/dev/null||true); case \"$t\" in {d}/*) pid=$(basename $(dirname \"$p\")); kill \"$pid\" 2>/dev/null || true ;; esac; done",
            d = sh_quote(&dir_s)
        );
        let _ = Command::new("sh").arg("-c").arg(&script).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    ensure_dir(dst)?;
    for entry in std::fs::read_dir(src).map_err(|e| format!("falha ao ler {}: {e}", src.display()))? {
        let entry = entry.map_err(|e| format!("falha ao ler entrada: {e}"))?;
        let path = entry.path();
        let name = entry.file_name();
        let name_s = name.to_string_lossy().to_string();
        if name_s.eq_ignore_ascii_case(".git") || name_s.eq_ignore_ascii_case("target")
            || name_s.eq_ignore_ascii_case(".installing") || name_s.eq_ignore_ascii_case(".installing_tmp")
            || name_s.eq_ignore_ascii_case(".nebula-install-marker") { continue; }
        if name_s.eq_ignore_ascii_case("node_modules") {
            let inside_unpacked = src.components().any(|c| c.as_os_str().to_string_lossy().eq_ignore_ascii_case("app.asar.unpacked"));
            if !inside_unpacked { continue; }
        }
        let out = dst.join(&name);
        let ft = entry.file_type().map_err(|e| format!("falha ao ler tipo {}: {e}", path.display()))?;
        if ft.is_dir() {
            if is_same_or_inside(&out, &path) || is_same_or_inside(&path, &out) || paths_equivalent(&path, &out) { continue; }
            copy_dir_recursive(&path, &out)?;
        } else if ft.is_file() {
            if let Some(parent) = out.parent() { ensure_dir(parent)?; }
            std::fs::copy(&path, &out).map_err(|e| format!("falha ao copiar {} -> {}: {e}", path.display(), out.display()))?;
            #[cfg(not(windows))]
            {
                // preserve executable bit best-effort
                if let Ok(meta) = std::fs::metadata(&path) {
                    use std::os::unix::fs::PermissionsExt;
                    let mode = meta.permissions().mode();
                    let _ = std::fs::set_permissions(&out, std::fs::Permissions::from_mode(mode));
                }
            }
        } else if ft.is_symlink() {
            #[cfg(not(windows))]
            {
                if let Ok(target) = std::fs::read_link(&path) {
                    let _ = std::fs::remove_file(&out);
                    let _ = std::os::unix::fs::symlink(target, &out);
                }
            }
        }
    }
    Ok(())
}

#[cfg(windows)]
fn ps_quote(s: &str) -> String { format!("'{}'", s.replace('\'', "''")) }

#[cfg(not(windows))]
fn sh_quote(s: &str) -> String { format!("'{}'", s.replace('\'', "'\"'\"'")) }

#[cfg(windows)]
fn run_powershell(script: &str) -> Result<(), String> {
    let mut cmd = Command::new("powershell.exe");
    cmd.arg("-NoProfile").arg("-ExecutionPolicy").arg("Bypass").arg("-Command").arg(script);
    cmd.stdin(Stdio::null());
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    let out = cmd.output().map_err(|e| format!("falha ao executar PowerShell: {e}"))?;
    if out.status.success() { Ok(()) } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        Err(if msg.is_empty() { format!("PowerShell retornou erro {}", out.status) } else { msg })
    }
}

#[cfg(not(windows))]
fn run_sh(script: &str) -> Result<String, String> {
    let out = Command::new("sh").arg("-c").arg(script)
        .stdin(Stdio::null()).output().map_err(|e| format!("falha ao executar shell: {e}"))?;
    if out.status.success() { Ok(String::from_utf8_lossy(&out.stdout).trim().to_string()) }
    else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        Err(if msg.is_empty() { format!("comando retornou erro {}", out.status) } else { msg })
    }
}

fn find_embedded_payload() -> Option<(PathBuf, u64, u64)> {
    let exe = std::env::current_exe().ok()?;
    let mut f = std::fs::File::open(&exe).ok()?;
    let len = f.metadata().ok()?.len();
    if len < FOOTER_LEN as u64 { return None; }
    f.seek(SeekFrom::End(-(FOOTER_LEN as i64))).ok()?;
    let mut footer = [0u8; FOOTER_LEN];
    f.read_exact(&mut footer).ok()?;
    let magic = &footer[8..8 + PAYLOAD_MAGIC.len()];
    if magic != PAYLOAD_MAGIC { return None; }
    let payload_len = u64::from_le_bytes(footer[0..8].try_into().ok()?);
    if payload_len == 0 || payload_len > len - FOOTER_LEN as u64 { return None; }
    let payload_offset = len - FOOTER_LEN as u64 - payload_len;
    Some((exe, payload_offset, payload_len))
}

fn extract_embedded_payload_to(install_dir: &Path, app: &tauri::AppHandle) -> Result<bool, String> {
    let Some((exe, offset, payload_len)) = find_embedded_payload() else { return Ok(false); };
    emit(app, 15, "payload", "Extraindo arquivos embutidos do instalador...");
    let stamp = format!("{}-{}", std::process::id(), now_ms());
    let temp_zip = std::env::temp_dir().join(format!("nebula-payload-{}.zip", stamp));
    let temp_extract = std::env::temp_dir().join(format!("nebula-payload-extract-{}", stamp));
    {
        let mut src = std::fs::File::open(&exe).map_err(|e| format!("falha ao abrir instalador: {e}"))?;
        src.seek(SeekFrom::Start(offset)).map_err(|e| format!("falha ao ler payload: {e}"))?;
        let mut limited = src.take(payload_len);
        let mut dst = std::fs::File::create(&temp_zip).map_err(|e| format!("falha ao criar zip temporario: {e}"))?;
        std::io::copy(&mut limited, &mut dst).map_err(|e| format!("falha ao copiar payload: {e}"))?;
    }
    emit(app, 35, "extract", "Extraindo payload...");
    #[cfg(windows)]
    {
        let script = format!(
            "$ErrorActionPreference = 'Stop'; $zip = {zip}; $dst = {dst}; if (Test-Path -LiteralPath $dst) {{ Remove-Item -LiteralPath $dst -Recurse -Force -ErrorAction SilentlyContinue }}; $parent = Split-Path -Parent $dst; if (-not (Test-Path -LiteralPath $parent)) {{ New-Item -ItemType Directory -Force -Path $parent | Out-Null }}; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $dst)",
            zip = ps_quote(&temp_zip.to_string_lossy()), dst = ps_quote(&temp_extract.to_string_lossy())
        );
        let r = run_powershell(&script);
        let _ = std::fs::remove_file(&temp_zip);
        r?;
    }
    #[cfg(not(windows))]
    {
        let _ = std::fs::create_dir_all(&temp_extract);
        let r = run_sh(&format!("unzip -q -o {} -d {}", sh_quote(&temp_zip.to_string_lossy()), sh_quote(&temp_extract.to_string_lossy())));
        let _ = std::fs::remove_file(&temp_zip);
        r.map(|_| ())?;
    }
    let preserve_data = install_dir.join("data").join("config.json").exists()
        || install_dir.join("data").join("library.json").exists()
        || install_dir.join("data").join("stats.json").exists();
    if preserve_data {
        let payload_data = temp_extract.join("data");
        if payload_data.exists() { let _ = std::fs::remove_dir_all(&payload_data); }
    }
    emit(app, 55, "copy", "Copiando arquivos para o destino...");
    std::fs::create_dir_all(install_dir).map_err(|e| format!("falha ao criar destino: {e}"))?;
    copy_dir_recursive(&temp_extract, install_dir)?;
    let _ = std::fs::remove_dir_all(&temp_extract);
    emit(app, 75, "extract", "Arquivos extraidos.");
    Ok(true)
}

// -------- Linux download + install helpers --------
#[cfg(not(windows))]
fn http_get(url: &str) -> Result<String, String> {
    // try curl, then wget. return detailed error on failure.
    let curl = format!("curl -fsSL --retry 2 --connect-timeout 15 -H {} {}", sh_quote("User-Agent: NebulaInstaller/1.0"), sh_quote(url));
    match run_sh(&curl) {
        Ok(out) if !out.trim().is_empty() => return Ok(out),
        Ok(_) => {}
        Err(_e) => {}
    }
    let wget = format!("wget -qO- --tries=2 --timeout=15 --header={} {}", sh_quote("User-Agent: NebulaInstaller/1.0"), sh_quote(url));
    match run_sh(&wget) {
        Ok(out) if !out.trim().is_empty() => Ok(out),
        Ok(_) => Err("resposta vazia do servidor".to_string()),
        Err(e) => Err(e),
    }
}

#[cfg(not(windows))]
fn json_extract_string(hay: &str, key: &str) -> Option<String> {
    let needle = format!("\"{}\"", key);
    let pos = hay.find(&needle)?;
    let rest = &hay[pos + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon+1..].trim_start();
    if !after.starts_with('"') { return None; }
    let inner = &after[1..];
    let mut out = String::new();
    let mut esc = false;
    for ch in inner.chars() {
        if esc { out.push(ch); esc = false; continue; }
        if ch == '\\' { esc = true; continue; }
        if ch == '"' { break; }
        out.push(ch);
    }
    if out.is_empty() { None } else { Some(out) }
}

#[cfg(not(windows))]
fn pick_linux_asset_urls(release_json: &str) -> Vec<(String, String)> {
    let mut candidates: Vec<(String,String)> = Vec::new();
    let key = "\"browser_download_url\"";
    let mut idx = 0;
    while let Some(p) = release_json[idx..].find(key) {
        let abs = idx + p;
        let window_start = abs.saturating_sub(600);
        let window_end = (abs + 800).min(release_json.len());
        let win = &release_json[window_start..window_end];
        let url = json_extract_string(win, "browser_download_url");
        let name = json_extract_string(win, "name").unwrap_or_default();
        if let Some(u) = url { if !name.is_empty() { candidates.push((name, u)); } }
        idx = abs + key.len();
    }
    let score = |n: &str| -> i32 {
        let l = n.to_lowercase();
        if l.contains("linux-unpacked") && (l.ends_with(".tar.gz") || l.ends_with(".tgz")) { return 100; }
        if l.ends_with(".appimage") && l.contains("x86_64") { return 90; }
        if l.ends_with(".appimage") { return 85; }
        if l.ends_with(".deb") && l.contains("amd64") { return 70; }
        0
    };
    let mut filtered: Vec<(String,String)> = candidates.into_iter().filter(|(n,_)| score(n) > 0).collect();
    filtered.sort_by(|a,b| score(&b.0).cmp(&score(&a.0)));
    filtered
}

#[cfg(not(windows))]
fn file_size(p: &Path) -> u64 { std::fs::metadata(p).map(|m| m.len()).unwrap_or(0) }

#[cfg(not(windows))]
fn install_linux_download(install_dir: &Path, app: &tauri::AppHandle) -> Result<(), String> {
    emit(app, 10, "download", "Consultando última versão no GitHub...");
    let api = format!("https://api.github.com/repos/{}/{}/releases/latest", REPO_OWNER, REPO_NAME);
    let mut candidates: Vec<(String,String)> = Vec::new();
    let mut tag = "v1.0.0".to_string();
    match http_get(&api) {
        Ok(release_json) => {
            if let Some(t) = json_extract_string(&release_json, "tag_name") { tag = t; }
            candidates = pick_linux_asset_urls(&release_json);
        }
        Err(e) => {
            emit(app, 12, "download", &format!("Aviso: API GitHub indisponível ({}). Usando fallback v1.0.0...", e));
        }
    }
    if candidates.is_empty() {
        let b = format!("https://github.com/{}/{}/releases/download/{}", REPO_OWNER, REPO_NAME, tag);
        candidates = vec![
            (format!("nebula-station-linux-unpacked.tar.gz"), format!("{}/nebula-station-linux-unpacked.tar.gz", b)),
            (format!("nebula-station-1.0.0-amd64.deb"), format!("{}/nebula-station-1.0.0-amd64.deb", b)),
            (format!("nebula-station-1.0.0-x86_64.AppImage"), format!("{}/nebula-station-1.0.0-x86_64.AppImage", b)),
        ];
    }

    let mut last_err = String::new();
    for (name, url) in &candidates {
        emit(app, 18, "download", &format!("Baixando: {} ...", name));
        let stamp = format!("{}-{}", std::process::id(), now_ms());
        let tmp = std::env::temp_dir().join(format!("nebula-dl-{}-{}", stamp, name.replace('/',"_")));
        let tmp_s = tmp.to_string_lossy().to_string();
        let dl_cmd = format!("curl -fL --retry 3 --retry-delay 1 --connect-timeout 20 -o {} {} || wget --timeout=30 --tries=3 -O {} {}",
            sh_quote(&tmp_s), sh_quote(url), sh_quote(&tmp_s), sh_quote(url));
        if let Err(e) = run_sh(&dl_cmd) { last_err = format!("falha no download de {}: {}", name, e); let _ = std::fs::remove_file(&tmp); continue; }
        let sz = file_size(&tmp);
        if sz < 1024 * 1024 { last_err = format!("download de {} parece inválido (arquivo muito pequeno: {} bytes)", name, sz); let _ = std::fs::remove_file(&tmp); continue; }

        let lower = name.to_lowercase();
        emit(app, 55, "extract", "Extraindo pacote...");
        ensure_dir(install_dir)?;
        let result: Result<(), String> = if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
            let ok_gz = run_sh(&format!("gzip -t {}", sh_quote(&tmp_s))).is_ok();
            if !ok_gz { Err("arquivo baixado não é um gzip válido (download corrompido ou bloqueado)".to_string()) }
            else {
                let extract_dir = std::env::temp_dir().join(format!("nebula-ex-{}", stamp));
                ensure_dir(&extract_dir)?;
                let ex = run_sh(&format!("tar -xzf {} -C {}", sh_quote(&tmp_s), sh_quote(&extract_dir.to_string_lossy())));
                if let Err(e) = ex { let _ = std::fs::remove_dir_all(&extract_dir); Err(format!("falha ao extrair tar.gz: {e}")) }
                else {
                    let _ = std::fs::remove_file(&tmp);
                    emit(app, 70, "copy", "Instalando arquivos...");
                    let mut src_root = extract_dir.clone();
                    if let Ok(entries) = std::fs::read_dir(&extract_dir) {
                        let items: Vec<_> = entries.flatten().collect();
                        if items.len() == 1 && items[0].path().is_dir() { src_root = items[0].path(); }
                        else { for it in &items { let p = it.path(); if p.is_dir() && looks_like_app_payload(&p) { src_root = p; break; } } }
                    }
                    let cp = copy_dir_recursive(&src_root, install_dir);
                    let _ = std::fs::remove_dir_all(&extract_dir);
                    cp
                }
            }
        } else if lower.ends_with(".appimage") {
            let target = install_dir.join("NebulaStation.AppImage");
            std::fs::copy(&tmp, &target).map_err(|e| format!("falha ao copiar AppImage: {e}"))?;
            let _ = std::fs::remove_file(&tmp);
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o755));
            let shim = install_dir.join("nebula-station");
            let shim_content = "#!/usr/bin/env bash\nset -euo pipefail\nDIR=\"$(cd \"$(dirname \"${BASH_SOURCE[0]}\")\" && pwd)\"\nexec \"$DIR/NebulaStation.AppImage\" \"$@\"\n".to_string();
            let _ = std::fs::write(&shim, shim_content);
            let _ = std::fs::set_permissions(&shim, std::fs::Permissions::from_mode(0o755));
            Ok(())
        } else if lower.ends_with(".deb") {
            emit(app, 60, "extract", "Extraindo pacote .deb...");
            let extract_dir = std::env::temp_dir().join(format!("nebula-ex-{}", stamp));
            ensure_dir(&extract_dir)?;
            let cmd = format!("cd {} && (ar x {} data.tar.xz 2>/dev/null || ar x {} data.tar.gz 2>/dev/null || ar x {} data.tar.zst 2>/dev/null) && mkdir -p raw && (tar -xf data.tar.xz -C raw 2>/dev/null || tar -xf data.tar.gz -C raw 2>/dev/null || tar --zstd -xf data.tar.zst -C raw 2>/dev/null || true)",
                sh_quote(&extract_dir.to_string_lossy()), sh_quote(&tmp_s), sh_quote(&tmp_s), sh_quote(&tmp_s));
            let ex = run_sh(&cmd);
            let _ = std::fs::remove_file(&tmp);
            if let Err(e) = ex { let _ = std::fs::remove_dir_all(&extract_dir); Err(format!("falha ao extrair .deb: {e}")) }
            else {
                emit(app, 72, "copy", "Instalando arquivos...");
                let raw = extract_dir.join("raw");
                let mut src_root: Option<PathBuf> = None;
                for cand in ["opt/Nebula Station", "opt/nebula-station", "opt/NebulaStation", "usr/lib/nebula-station", "usr/lib/NebulaStation"] {
                    let p = raw.join(cand);
                    if p.is_dir() && looks_like_app_payload(&p) { src_root = Some(p); break; }
                }
                if src_root.is_none() {
                    if let Ok(out) = run_sh(&format!("find {} -maxdepth 5 -type f \\( -name 'nebula-station' -o -name 'NebulaStation' -o -name 'AppRun' \\) -print -quit", sh_quote(&raw.to_string_lossy()))) {
                        let o = out.trim(); if !o.is_empty() { if let Some(parent) = PathBuf::from(o).parent() { src_root = Some(parent.to_path_buf()); } }
                    }
                }
                match src_root {
                    Some(sr) => { let cp = copy_dir_recursive(&sr, install_dir); let _ = std::fs::remove_dir_all(&extract_dir); cp }
                    None => { let _ = std::fs::remove_dir_all(&extract_dir); Err("Não foi possível localizar os arquivos do app dentro do .deb.".to_string()) }
                }
            }
        } else {
            let _ = std::fs::remove_file(&tmp);
            Err(format!("Tipo de asset não suportado: {}", name))
        };

        match result {
            Ok(()) => {
                #[cfg(not(windows))]
                {
                    use std::os::unix::fs::PermissionsExt;
                    for nm in ["nebula-station","NebulaStation","nebula-station.bin","AppRun","NebulaStation.AppImage","chrome-sandbox"] {
                        let p = install_dir.join(nm);
                        if p.is_file() { let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)); }
                    }
                }
                return Ok(());
            }
            Err(e) => { last_err = format!("{}: {}", name, e); let _ = std::fs::remove_file(&tmp); continue; }
        }
    }
    Err(format!("Não foi possível instalar o Nebula (tentou os assets da release). Último erro: {}. Verifique sua conexão e tente novamente.", last_err))
}

fn looks_like_app_payload(p: &Path) -> bool {
    #[cfg(windows)]
    {
        return p.join("PS5Interface.exe").exists()
            || p.join("NebulaStation.exe").exists()
            || p.join("Nebula Station.exe").exists()
            || p.join("nebula-station.exe").exists();
    }
    #[cfg(not(windows))]
    {
        return p.join("nebula-station").exists()
            || p.join("NebulaStation").exists()
            || p.join("nebula-station.bin").exists()
            || p.join("AppRun").exists()
            || p.join("NebulaStation.AppImage").exists();
    }
}

fn is_valid_source(p: &Path, install_dir: &Path) -> bool {
    if !p.exists() || !p.is_dir() { return false; }
    if is_same_or_inside(install_dir, p) || is_same_or_inside(p, install_dir) { return false; }
    looks_like_app_payload(p)
}

fn resolve_source_dir(opt: &InstallOptions, install_dir: &Path) -> Option<PathBuf> {
    let usable = |p: &Path| -> bool {
        p.exists() && p.is_dir() && !paths_equivalent(p, install_dir)
            && !is_same_or_inside(p, install_dir) && !is_same_or_inside(install_dir, p)
            && looks_like_app_payload(p)
    };
    if let Some(s) = opt.source_dir.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(s);
        if usable(&p) { return Some(p); }
    }
    if let Ok(s) = std::env::var("NEBULA_SOURCE_DIR") {
        let t = s.trim();
        if !t.is_empty() { let p = PathBuf::from(t); if usable(&p) { return Some(p); } }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidates = [dir.join("NebulaStation"), dir.join("payload"), dir.join("..").join("NebulaStation"), dir.join("linux-unpacked")];
            for c in candidates { if is_valid_source(&c, install_dir) { return Some(c); } }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        for c in [cwd.join("NebulaStation"), cwd.join("linux-unpacked"), cwd.clone()] {
            if is_valid_source(&c, install_dir) { return Some(c); }
        }
    }
    None
}

fn resolve_launch_target(install_dir: &Path) -> Option<PathBuf> {
    #[cfg(windows)]
    let candidates: Vec<PathBuf> = vec![
        install_dir.join("PS5Interface.exe"), install_dir.join("NebulaStation.exe"),
        install_dir.join("Nebula Station.exe"), install_dir.join("nebula-station.exe"),
    ];
    #[cfg(not(windows))]
    let candidates: Vec<PathBuf> = vec![
        install_dir.join("nebula-station"), install_dir.join("NebulaStation"),
        install_dir.join("nebula-station.bin"), install_dir.join("AppRun"),
        install_dir.join("NebulaStation.AppImage"),
    ];
    for c in &candidates { if c.is_file() { return Some(c.clone()); } }
    if let Ok(entries) = std::fs::read_dir(install_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                #[cfg(windows)]
                let names = ["PS5Interface.exe", "NebulaStation.exe", "Nebula Station.exe", "nebula-station.exe"];
                #[cfg(not(windows))]
                let names = ["nebula-station", "NebulaStation", "nebula-station.bin", "AppRun"];
                for name in names { let c = p.join(name); if c.is_file() { return Some(c); } }
            }
        }
    }
    None
}

fn candidate_install_dirs(preferred: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    let mut push = |p: PathBuf| { if p.as_os_str().is_empty() { return; } if !out.iter().any(|x| paths_equivalent(x, &p)) { out.push(p); } };
    push(preferred.to_path_buf());
    push(default_install_path());
    #[cfg(windows)]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let base = PathBuf::from(&local);
            push(base.join("Nebula Station")); push(base.join("NebulaStation")); push(base.join("Programs").join("Nebula Station"));
        }
        if let Ok(pf) = std::env::var("ProgramFiles") { push(PathBuf::from(&pf).join("Nebula Station")); }
    }
    #[cfg(not(windows))]
    {
        if let Ok(home) = std::env::var("HOME") {
            let h = PathBuf::from(&home);
            push(h.join(".local").join("share").join("NebulaStation"));
            push(h.join(".local").join("share").join("Nebula Station"));
        }
    }
    if let Ok(exe) = std::env::current_exe() { if let Some(parent) = exe.parent() { push(parent.to_path_buf()); } }
    out
}

fn launch_target(target: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        let ext = target.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
        if ext == "cmd" || ext == "bat" {
            let mut cmd = Command::new("cmd.exe");
            cmd.arg("/C").arg("start").arg("").arg(target);
            if let Some(parent) = target.parent() { cmd.current_dir(parent); }
            cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
            cmd.creation_flags(CREATE_NO_WINDOW);
            cmd.spawn().map_err(|e| format!("falha ao iniciar launcher: {e}"))?;
            return Ok(());
        }
        let mut cmd = Command::new(target);
        if let Some(parent) = target.parent() { cmd.current_dir(parent); }
        cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.spawn().map_err(|e| format!("falha ao iniciar app: {e}"))?;
        return Ok(());
    }
    #[cfg(not(windows))]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(target) {
            let m = meta.permissions().mode();
            if m & 0o111 == 0 { let _ = std::fs::set_permissions(target, std::fs::Permissions::from_mode(m | 0o755)); }
        }
        let mut cmd = Command::new(target);
        if let Some(parent) = target.parent() { cmd.current_dir(parent); }
        cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        cmd.spawn().map_err(|e| format!("falha ao iniciar app: {e}"))?;
        Ok(())
    }
}

fn create_shortcuts(install_dir: &Path, launcher: &Path, desktop: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        let start_menu = std::env::var("APPDATA").ok().filter(|s| !s.trim().is_empty())
            .map(|s| PathBuf::from(s).join("Microsoft\\Windows\\Start Menu\\Programs"))
            .unwrap_or_else(|| PathBuf::from(std::env::var("USERPROFILE").unwrap_or_default()).join("AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs"));
        let desktop_dir = std::env::var("USERPROFILE").ok().filter(|s| !s.trim().is_empty()).map(|s| PathBuf::from(s).join("Desktop"));
        let mut script = String::new();
        script.push_str("$Wsh = New-Object -ComObject WScript.Shell\n");
        script.push_str(&format!("$start = {}\n", ps_quote(&start_menu.to_string_lossy())));
        script.push_str("New-Item -ItemType Directory -Force -Path $start | Out-Null\n");
        script.push_str("$lnk = $Wsh.CreateShortcut((Join-Path $start 'Nebula Station.lnk'))\n");
        script.push_str(&format!("$lnk.TargetPath = {}\n", ps_quote(&launcher.to_string_lossy())));
        script.push_str(&format!("$lnk.WorkingDirectory = {}\n", ps_quote(&install_dir.to_string_lossy())));
        script.push_str("$lnk.WindowStyle = 1\n$lnk.Description = 'Nebula Station'\n$lnk.Save()\n");
        if desktop { if let Some(desk) = desktop_dir {
            script.push_str(&format!("$desk = {}\n", ps_quote(&desk.to_string_lossy())));
            script.push_str("New-Item -ItemType Directory -Force -Path $desk | Out-Null\n");
            script.push_str("$dlnk = $Wsh.CreateShortcut((Join-Path $desk 'Nebula Station.lnk'))\n");
            script.push_str(&format!("$dlnk.TargetPath = {}\n", ps_quote(&launcher.to_string_lossy())));
            script.push_str(&format!("$dlnk.WorkingDirectory = {}\n", ps_quote(&install_dir.to_string_lossy())));
            script.push_str("$dlnk.WindowStyle = 1\n$dlnk.Description = 'Nebula Station'\n$dlnk.Save()\n");
        }}
        return run_powershell(&script);
    }
    #[cfg(not(windows))]
    {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
        let apps_dir = std::env::var("XDG_DATA_HOME").ok().filter(|s| !s.trim().is_empty()).map(PathBuf::from).unwrap_or_else(|| PathBuf::from(&home).join(".local/share")).join("applications");
        let bin_dir = PathBuf::from(&home).join(".local/bin");
        std::fs::create_dir_all(&apps_dir).map_err(|e| format!("falha ao criar {}: {e}", apps_dir.display()))?;
        std::fs::create_dir_all(&bin_dir).map_err(|e| format!("falha ao criar {}: {e}", bin_dir.display()))?;

        let icon = install_dir.join("icon.png");
        let icon_line = if icon.exists() { format!("Icon={}\n", icon.to_string_lossy()) } else { String::new() };
        let desktop_entry = format!(
            "[Desktop Entry]\nType=Application\nName=Nebula Station\nComment=Gerencie e jogue seus jogos PS5\nExec={}\nPath={}\n{}Terminal=false\nCategories=Game;Utility;\nStartupNotify=true\n",
            launcher.to_string_lossy(), install_dir.to_string_lossy(), icon_line
        );
        let desktop_file = apps_dir.join("nebula-station.desktop");
        std::fs::write(&desktop_file, desktop_entry).map_err(|e| format!("falha ao criar .desktop: {e}"))?;
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&desktop_file, std::fs::Permissions::from_mode(0o755));

        let link = bin_dir.join("nebula-station");
        let _ = std::fs::remove_file(&link);
        let _ = std::os::unix::fs::symlink(launcher, &link);

        if desktop {
            let desk = std::env::var("XDG_DESKTOP_DIR").ok().filter(|s| !s.trim().is_empty()).map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from(&home).join("Desktop"));
            if desk.exists() {
                let dest = desk.join("nebula-station.desktop");
                let _ = std::fs::copy(&desktop_file, &dest);
                let _ = std::fs::set_permissions(&dest, std::fs::Permissions::from_mode(0o755));
            }
        }
        let _ = run_sh(&format!("update-desktop-database {} >/dev/null 2>&1 || true", sh_quote(&apps_dir.to_string_lossy())));
        Ok(())
    }
}

fn write_uninstall_registry(_install_dir: &Path, _launcher: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        let uninstall_cmd = format!("cmd.exe /c rmdir /s /q \"{}\"", _install_dir.to_string_lossy());
        let script = format!(
            "$key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NebulaStation'\nNew-Item -Path $key -Force | Out-Null\nNew-ItemProperty -Path $key -Name 'DisplayName' -Value 'Nebula Station' -PropertyType String -Force | Out-Null\nNew-ItemProperty -Path $key -Name 'DisplayVersion' -Value '0.10.5' -PropertyType String -Force | Out-Null\nNew-ItemProperty -Path $key -Name 'Publisher' -Value 'Isplay136' -PropertyType String -Force | Out-Null\nNew-ItemProperty -Path $key -Name 'InstallLocation' -Value {install} -PropertyType String -Force | Out-Null\nNew-ItemProperty -Path $key -Name 'DisplayIcon' -Value {icon} -PropertyType String -Force | Out-Null\nNew-ItemProperty -Path $key -Name 'UninstallString' -Value {uninstall} -PropertyType String -Force | Out-Null\nNew-ItemProperty -Path $key -Name 'NoModify' -Value 1 -PropertyType DWord -Force | Out-Null\nNew-ItemProperty -Path $key -Name 'NoRepair' -Value 1 -PropertyType DWord -Force | Out-Null\n",
            install = ps_quote(&_install_dir.to_string_lossy()), icon = ps_quote(&_launcher.to_string_lossy()), uninstall = ps_quote(&uninstall_cmd)
        );
        return run_powershell(&script);
    }
    #[cfg(not(windows))]
    { Ok(()) }
}

#[tauri::command]
fn get_default_install_path() -> String { default_install_path().to_string_lossy().to_string() }

#[tauri::command]
async fn launch_nebula(app: tauri::AppHandle, install_dir: Option<String>) -> Result<String, String> {
    let preferred = install_dir.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()).map(PathBuf::from).unwrap_or_else(default_install_path);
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
    Err(format!("Nebula Station nao encontrada. Locais verificados: {}. Reinstale usando este instalador.", tried.join(" | ")))
}

#[tauri::command]
async fn install_nebula(app: tauri::AppHandle, options: Option<InstallOptions>) -> Result<String, String> {
    let opts = options.unwrap_or_default();
    let install_dir = opts.install_path.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()).map(PathBuf::from).unwrap_or_else(default_install_path);

    emit(&app, 2, "prepare", "Preparando instalacao...");
    ensure_dir(&install_dir)?;
    let _ = std::fs::remove_file(install_dir.join(".installing"));
    let _ = std::fs::remove_file(install_dir.join(".installing_tmp"));
    let _ = std::fs::remove_file(install_dir.join(".nebula-install-marker"));

    emit(&app, 3, "prepare", "Fechando instancias em execucao...");
    close_running_in_dir(&install_dir);
    std::thread::sleep(std::time::Duration::from_millis(600));

    let embedded_used = extract_embedded_payload_to(&install_dir, &app)?;
    if !embedded_used {
        emit(&app, 8, "source", "Localizando arquivos do Nebula Station...");
        let explicit_source = opts.source_dir.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty())
            .map(PathBuf::from).filter(|p| is_valid_source(p, &install_dir))
            .or_else(|| std::env::var("NEBULA_SOURCE_DIR").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).map(PathBuf::from).filter(|p| is_valid_source(p, &install_dir)));
        let source = explicit_source.or_else(|| resolve_source_dir(&opts, &install_dir));

        if let Some(src) = source {
            let overlaps = paths_equivalent(&src, &install_dir) || is_same_or_inside(&install_dir, &src) || is_same_or_inside(&src, &install_dir);
            if overlaps {
                emit(&app, 72, "source", "Origem ja e o destino; nenhum arquivo copiado.");
            } else {
                emit(&app, 20, "copy", "Copiando arquivos...");
                copy_dir_recursive(&src, &install_dir)?;
                emit(&app, 72, "copy", "Arquivos copiados.");
            }
        } else if looks_like_app_payload(&install_dir) {
            emit(&app, 72, "source", "Instalacao existente detectada; atalhos/registro serao atualizados.");
        } else {
            #[cfg(not(windows))]
            {
                install_linux_download(&install_dir, &app)?;
            }
            #[cfg(windows)]
            {
                return Err("Instalador sem payload embutido e nenhum app do Nebula Station foi encontrado. Baixe o instalador completo ou aponte NEBULA_SOURCE_DIR para a pasta do app.".to_string());
            }
        }
    }

    emit(&app, 80, "launcher", "Configurando atalhos...");
    #[cfg(windows)]
    { let _ = std::fs::remove_file(install_dir.join("Nebula Station.cmd")); }
    let launcher = resolve_launch_target(&install_dir).unwrap_or_else(|| {
        #[cfg(windows)] { return install_dir.join("PS5Interface.exe"); }
        #[cfg(not(windows))] { return install_dir.join("nebula-station"); }
    });

    let desktop = opts.create_desktop_shortcut.unwrap_or(true);
    if let Err(e) = create_shortcuts(&install_dir, &launcher, desktop) {
        emit(&app, 90, "shortcuts", &format!("Aviso: atalho nao criado ({e})"));
    }

    #[cfg(windows)]
    { emit(&app, 94, "registry", "Registrando no Windows..."); let _ = write_uninstall_registry(&install_dir, &launcher); }
    #[cfg(not(windows))]
    { emit(&app, 94, "registry", "Finalizando configuracao..."); }

    emit(&app, 100, "done", "Instalacao concluida.");
    Ok(install_dir.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Workaround for black/blank screen on some Linux GPU/WebKitGTK setups.
    #[cfg(not(windows))]
    {
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
        if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
            std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
        }
        // On Wayland+some GPUs WebKitGTK can stay blank; prefer XWayland when available.
        let is_wayland = std::env::var("XDG_SESSION_TYPE").map(|v| v.eq_ignore_ascii_case("wayland")).unwrap_or(false)
            || std::env::var_os("WAYLAND_DISPLAY").is_some();
        let has_x11 = std::env::var_os("DISPLAY").is_some();
        if is_wayland && has_x11 && std::env::var_os("GDK_BACKEND").is_none() {
            std::env::set_var("GDK_BACKEND", "x11");
        }
    }
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![install_nebula, launch_nebula, get_default_install_path])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
