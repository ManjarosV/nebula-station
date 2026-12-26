# Nebula Station

<p align="center">
  <b>Launcher de jogos para PC com visual de console (estilo PS5).</b><br/>
  Detecta jogos instalados e ROMs, organiza tudo em uma interface navegável por teclado/controle e abre em um clique.
</p>

<p align="center">
  <img alt="Plataforma" src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-0a84ff">
  <img alt="Stack" src="https://img.shields.io/badge/stack-Electron%20%2B%20Node.js-7c5cff">
  <img alt="Licença" src="https://img.shields.io/badge/license-MIT-2ea043">
  <img alt="Versão" src="https://img.shields.io/badge/version-1.0.0-8a8f98">
</p>

<p align="center">
  <img alt="Windows" src="https://img.shields.io/badge/Windows-release%20dispon%C3%ADvel-2ea043?logo=windows&logoColor=white">
  <img alt="Linux" src="https://img.shields.io/badge/Linux-em%20desenvolvimento%20(parceiro)-f59e0b?logo=linux&logoColor=white">
</p>

<p align="center">
  <a href="https://github.com/ManjarosV/nebula-station/releases/latest">
    <img alt="Download" src="https://img.shields.io/badge/baixar-releases-7c5cff?style=for-the-badge">
  </a>
</p>

<p align="center">
  <img src="assets/nebula-demo.gif" alt="Demo do Nebula Station no Windows" width="900">
  <br/>
  <img alt="GIF Windows" src="https://img.shields.io/badge/GIF-gravado%20no%20Windows-0078D6?logo=windows&logoColor=white">
  <br/>
  <sub>Demo gravado no <b>Windows</b> — navegação real na interface. A versão Linux está em desenvolvimento pelo parceiro.</sub>
</p>

---

## Sobre

**Nebula Station** é um launcher open-source que reúne jogos de PC e jogos retro (ROMs/emuladores) em uma única interface com navegação de console. O foco é o modo sofá: ligar, navegar pelo controle/teclado e jogar.

Este é o repositório único do projeto, com desenvolvimento das versões **Windows** e **Linux**.

## O que ele faz

- **Jogos de PC**: detecta jogos/atalhos instalados e exibe na biblioteca.
- **ROMs / Emuladores**: organiza por sistema e inicia com o emulador configurado.
- **Arte automática (ícones e fundos)**:
  - **Jogos de PC**: extrai o ícone do executável e gera/resolve o papel de parede local automaticamente no boot (`ensureAllPcGameArt` em `src/main/library/pc-wallpaper.js`, disparado em `src/main/index.js`). Também busca wallpaper online por jogo (fonte `auto`: oficial/Steam/SteamGridDB) via `src/main/library/pc-art-network.js` (ação `pcgames:downloadWallpapers` em `src/main/ipc/register-pc-games-ipc.js`).
  - **ROMs**: baixa capas/thumbnails automaticamente do servidor de thumbnails Libretro (`https://thumbnails.libretro.com/`) quando `coverDownload` está ativo (`enqueueCoverDownloads` em `src/main/library/cover-downloads.js`, disparado no boot em `src/main/index.js`).
- **Capas/fundos personalizados**: é possível definir capa/fundo manualmente por jogo.
- **Navegação por controle**: interface pensada para teclado/controle (estilo console).
- **Perfil & conquistas**: avatar/nome e integração com RetroAchievements.

## Download

Baixe os artefatos publicados na página de releases:

- **Windows (disponível nesta release)**: instalador `Nebula-Station-Setup-Windows.exe` (Tauri) — https://github.com/ManjarosV/nebula-station/releases/latest
- **Linux (em desenvolvimento, parceiro)**: pacotes (AppImage / pacman, alvo Arch) serão publicados quando a versão Linux estiver pronta. O código-fonte já está neste repositório.

## Rodar a partir do código

Pré-requisito: Node.js (recomendado 20+).

```bash
npm install
npm start
```

Modo dev: `npm run dev`.

## Build

- **Windows (instalador, Tauri)**: `npm run installer:build` (saída em `installer-tauri/src-tauri/target/release/`).
- **Linux (Electron Builder)**: `npm run build:linux` (AppImage) / `npm run build:linux:dir` (diretório, para smoke test). O alvo Linux do projeto é Arch (AppImage/pacman), conforme `build.linux` no `package.json`.

> Nota: a release **v1.0.0 é somente Windows**. O auto-update é focado no Windows. A versão Linux segue em desenvolvimento pelo parceiro (código neste repo).

## Estrutura

- `src/main/` — processo principal (Electron).
- `src/preload/` — bridge segura.
- `src/renderer/` — interface (HTML/CSS/JS).
- `src/platform/` — abstrações por sistema (Win/Linux).
- `installer-tauri/` — instalador Windows (Tauri).
- `assets/` — mídias usadas no README.

## Scripts úteis

- `npm start` / `npm run dev` — iniciar o app
- `npm run build:win:dir` — empacota Windows (Electron Builder, diretório)
- `npm run build:linux` / `npm run build:linux:dir` — build Linux
- `npm run installer:build` — instalador Windows (Tauri)
- `npm run lint` / `npm run format` / `npm test`

## Contribuindo

Issues e PRs são bem-vindos. Para mudanças maiores, abra uma issue antes para alinhar o caminho.

## Licença

MIT — veja `LICENSE`.

## Créditos

- [ManjarosV](https://github.com/ManjarosV) (Windows)
- [isplay136](https://github.com/Isplay136) (Linux)
