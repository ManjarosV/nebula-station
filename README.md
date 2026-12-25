# Nebula Station

<p align="center">
  <b>Central de jogos para PC com visual de console (estilo PS5).</b><br/>
  Detecta jogos instalados e ROMs, organiza em uma interface navegável por teclado/controle e abre tudo em um clique.
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-0a84ff">
  <img alt="Stack" src="https://img.shields.io/badge/stack-Electron%20%2B%20Node.js-7c5cff">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-2ea043">
  <img alt="Version" src="https://img.shields.io/badge/version-0.10.24-8a8f98">
</p>

<p align="center">
  <img src="assets/installer-demo.gif" alt="Preview do instalador Nebula Station" width="820">
  <br/>
  <sub>Instalador do Nebula Station (Windows) — fundo reativo com pixels/mesh e glow suave ao mouse.</sub>
</p>

---

## Sobre o projeto

**Nebula Station** é um launcher open-source que reúne jogos de PC e jogos retro (ROMs/emuladores) em uma única interface com navegação de console. O foco é "modo console" no PC: ligar, navegar pelo controle/teclado e jogar.

Este é o **repositório único** do projeto, unificando o desenvolvimento das versões **Windows** e **Linux** em uma base só (cross-platform).

- **Windows:** [ManjarosV](https://github.com/ManjarosV)
- **Linux:** [isplay136](https://github.com/Isplay136)

## O que faz

- **Escaneia e lista jogos de PC** (Steam, Epic, Ubisoft, GOG, etc. quando detectáveis).
- **Escaneia ROMs** por pastas configuradas e abre com o emulador definido por sistema.
- **Busca capas/arte automaticamente** (ex.: SteamGridDB) e guarda em cache local.
- **Interface "console-like"**: navegação por teclado/controle, atalhos e fluxo rápido.
- **Configurações persistentes** em JSON (tema, pastas, preferências, etc.).

## Preview

<p align="center">
  <img src="assets/installer-demo.gif" alt="Demo do instalador Nebula Station" width="820">
</p>

> O GIF acima mostra o instalador temático (Tauri) do Nebula Station com background reativo (pixels caindo no idle + glow/pull suave ao mover o mouse).

## Requisitos

- **Node.js 18+** (recomendado: 20+)
- **npm**
- Windows 10/11 ou Linux
- (Opcional) SteamGridDB API key para capas
- (Opcional, para build do instalador) toolchain **Rust/Tauri**

## Como rodar

```bash
npm install
npm start
```

Modo dev (com DevTools):

```bash
npm run dev
```

## Build / Instalador

App (Electron):

```bash
npm run build
```

Instalador temático (Tauri, Windows):

```bash
cd installer-tauri
npm install
npm run tauri:dev     # modo dev
npm run tauri:build   # gera o executável do instalador
```

## Estrutura (visão rápida)

- `src/main` — processo principal (Electron) + IPC handlers
- `src/main/scanners` — detectores/scan (Steam/Epic/ROMs/...)
- `src/main/services` — integrações (ex.: SteamGridDB)
- `src/preload` — bridge segura (contextBridge) para o renderer
- `src/renderer` — UI (HTML/CSS/JS)
- `data` — config/cache locais (gerados em runtime; não versionar segredos)
- `installer-tauri` — instalador temático do app (Tauri + React)
- `docs` — notas técnicas e plano de refatoração

## Configuração e cache

- Config do usuário: `data/config.json` (gerado automaticamente a partir de defaults)
- Cache: `data/cache/` (capas, índices, etc.)

O projeto já inclui regras de `.gitignore` para evitar commitar caches e arquivos locais.

## Atualização (auto-update)

O app usa `electron-updater` com provider GitHub (`ManjarosV/nebula-station`).

- Na inicialização (app empacotado, Windows), se `updates.enabled` e `updates.checkOnStartup` estiverem ativos, ele checa o `latest.yml` do release mais recente.
- Se houver versão nova, mostra um banner na interface (não baixa sozinho). O usuário clica **Baixar** -> download com progresso -> **Reiniciar e instalar**.
- O auto-update instala pelo artefato NSIS apontado no `latest.yml`.

## Scripts

- `npm start` — inicia o app
- `npm run dev` — inicia com `--dev`
- `npm run build` — build (electron-builder)
- `npm run lint` — lint
- `npm run format` — prettier (write)
- `npm test` — testes (node --test)

## Contribuindo

Ideias, issues e PRs são bem-vindos. Se for mexer em algo maior, abra uma issue antes para alinhar o caminho.

## Licença

MIT — veja `LICENSE`.

## Créditos

- [ManjarosV](https://github.com/ManjarosV) (Windows)
- [isplay136](https://github.com/Isplay136) (Linux)
