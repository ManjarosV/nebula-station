# Mapa do projeto (para humanos)

Este repo é o **projeto único** do Nebula Station (Windows + Linux). Este arquivo explica "onde fica o quê" de forma direta.

## Pastas principais

| Pasta | O que é |
|---|---|
| `src/main/` | Processo principal do Electron (Node). Janela, IPC, scan de jogos/ROMs, emuladores, auto-update, config. |
| `src/renderer/` | Interface (HTML/CSS/JS). Aqui ficam as telas, o boot, o overlay, a navegação por controle/teclado. |
| `src/preload/` | Bridge segura entre renderer e main (`window.*` exposto pro front). |
| `src/platform/` | Abstrações por sistema operacional (Windows/Linux). Código específico de SO deve passar por aqui/guards. |
| `build/` | Scripts de build/empacotamento (electron-builder) e preparação de payload. |
| `installer-tauri/` | Instalador gráfico do Windows (Tauri + React + Vite). Gera o `Nebula-Station-Setup-*.exe`. |
| `assets/` | Ícones/imagens usados no app/build. |
| `.github/workflows/` | CI/workflows (release Linux é manual/dispatch para evitar disparos acidentais por tag). |
| `data/` | **Local/runtime** (config, biblioteca, capas, cache). Ignorado pelo git. Não versionar. |
| `test/` | Testes (`node --test`). |
| `docs/` | Documentação do projeto. |

## Pontos de entrada (para debug rápido)

- **Main (Electron):** `src/main/index.js` (cria janela, registra IPC, inicia scan/input, auto-update).
- **Renderer (UI):** `src/renderer/scripts/main.js` → inicializa boot e views.
- **Boot (animação/início):** `src/renderer/scripts/boot/boot-orchestrator.js` + `boot-state-machine.js` + `shader-preparation.js`.
- **Config padrão:** `src/main/defaults/default-config.js` (defaults) e `src/main/core/config-migration.js` (migração de configs antigas).
- **Scan de jogos:** `src/main/library/` (Steam/PC/ROMs/capas).

## Como rodar

```bash
npm install
npm start
```

Windows build: `npm run build` (NSIS) / `npm run build:dir`.  
Linux build: `npm run build:linux`.

## Convenção de plataforma

- Base única em `src/`; não duplicar "pasta windows / pasta linux".
- Diferenças de SO: `src/platform/index.js` + guards (`process.platform`).
- Não usar API win32-only sem guard. No Linux, preferir `xdg-open`/ferramentas nativas via camada de plataforma.

## Donos / colaboração

- Windows: ManjarosV
- Linux: isplay136

Fluxo: `git pull` → branch `feat/...` → commit → PR/push. Ver `README.md`.