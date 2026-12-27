# Nebula Station Setup (Linux) — Instalador Tauri

Este é o instalador gráfico do **Nebula Station** para Linux, com a mesma interface/UX do instalador do Windows (Tauri + React).

## O que ele faz
- Detecta/usa o diretório padrão de instalação: `~/.local/share/NebulaStation`
- Se houver **payload embutido** (modo instalador completo), extrai e instala.
- Se não houver payload (modo online/dev), ele **baixa automaticamente** a última release do GitHub (`ManjarosV/nebula-station`) escolhendo o melhor asset para Linux:
  - `linux-unpacked.tar.gz` / `.tar.gz` (preferido, sem FUSE)
  - `.deb` (extrai via `dpkg-deb`/`ar`, sem precisar de root)
  - `.AppImage` (fallback; pode exigir FUSE no sistema)
- Cria atalho no menu (`~/.local/share/applications/nebula-station.desktop`) e um link em `~/.local/bin/nebula-station`.
- Botão **Abrir Nebula Station** ao final.

## Build (no Linux)
Dependências típicas (Debian/Ubuntu):
```bash
sudo apt install -y build-essential curl wget libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev patchelf
```
Também é necessário Rust + Node.js.

```bash
cd installer-linux
npm install
npm run tauri build
```

## Observação
- O auto-update do app (Electron) é separado do instalador. Para o auto-update Linux funcionar, publique também `latest-linux.yml` + `AppImage` no release (já configurado no fluxo de release).
- Este instalador foi pensado para ser **baixo risco**: não mexe no código do app Windows/Linux, apenas adiciona uma opção gráfica de instalação para Linux.