# Nebula Station

<p align="center">
  <b>Central de jogos para PC com visual de console (estilo PS5).</b><br/>
  Detecta jogos instalados e ROMs, organiza em uma interface navegável por teclado/controle e abre tudo em um clique.
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0a84ff">
  <img alt="Stack" src="https://img.shields.io/badge/stack-Electron%20%2B%20Node.js-7c5cff">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-2ea043">
  <img alt="Version" src="https://img.shields.io/badge/version-0.10.5-8a8f98">
</p>

---

## O que é

**Nebula Station** é um launcher open-source para Windows que reúne jogos de PC e jogos retro (ROMs/emuladores) em uma única interface com navegação de console. O foco é "modo console" no PC: ligar, navegar pelo controle/teclado e jogar.

## O que faz

- **Jogos de PC (auto-detecção):** lê bibliotecas instaladas (Steam, Epic, GOG, Ubisoft Connect, EA App, Battle.net, Amazon Games, Riot) e importa atalhos (`.lnk`/`.url`) de Desktop, Menu Iniciar e pastas configuradas.
- **Jogos retro (ROMs):** escaneia pastas de ROM configuradas por sistema e detecta pastas comuns (`Emulation/roms`, `ROMs`, `RetroArch/...`) sem varredura cega do disco.
- **Scan manual:** botão para procurar jogos novos (PC + retro) e adicionar na hora.
- **Interface estilo PS5:** home com cards, biblioteca, coleções, tela de detalhes do jogo/opções, temas e animações.
- **Boot animado:** sequência de boot com logo PlayStation.
- **Controle:** XInput/Xbox, DualShock 4 e DualSense (via `node-hid`), navegação por teclado.
- **Capas/arte:** busca/download de capas e arte (IGDB/RAWG/Steam, conforme configuração), ícone extraído do executável quando disponível.
- **Perfis, favoritos, coleções, tempo de jogo, RetroAchievements** (configurável).
- **Overlay in-game / console mode:** atalho/PS button para abrir overlay; modo console (`--console-mode` ou `EMU_CONSOLE_MODE=1`).
- **Instalador dedicado (Tauri):** setup gráfico para instalar, criar atalhos e desinstalar.

## Como executar (usuário final)

1. Baixe na página de [Releases](https://github.com/ManjarosV/nebula-station/releases/latest).
2. Escolha um instalador:
   - **`Nebula-Station-Setup-vX.Y.Z.exe`** — instalador Tauri (recomendado para instalação manual). Instala em `%LOCALAPPDATA%\Nebula Station` (padrão), cria atalhos e registro de desinstalação.
   - **`PS5-Interface-Setup-vX.Y.Z.exe`** — instalador NSIS (electron-builder). Também funciona para instalação manual; é o formato usado pelo auto-update in-app.
3. Execute o instalador e abra o **Nebula Station** pelo atalho.

Requisitos: Windows 10/11 x64. Para rodar ROMs, os emuladores de cada sistema precisam estar instalados (veja `requisites.md`).

## Como executar via source (desenvolvimento)

Requisitos: **Node.js >= 20**, npm, Windows 10/11. (Dependências nativas: `koffi`, `node-hid` — o npm instala binários pré-compilados; se faltar, é necessário toolchain de build do Node/gyp.)

```powershell
git clone https://github.com/ManjarosV/nebula-station.git
cd nebula-station
npm install
npm start
```

`npm start` sobe o Electron em modo dev (usa o código de `src/`).

## Build

```powershell
# Instalador NSIS (electron-builder) — gera dist/PS5-Interface-Setup-<versao>.exe + latest.yml
npm run build

# Build em pasta (sem instalador)
npm run build:dir

# Publicar release NSIS (gera + envia latest.yml/exe/blockmap para o GitHub Release)
npm run release
```

Build do instalador Tauri (setup gráfico):

```powershell
npm run installer:dev     # modo dev
npm run installer:build   # gera o setup (requer toolchain Rust/Tauri configurada)
```

## Atualização (auto-update)

O app usa `electron-updater` com provider GitHub (`ManjarosV/nebula-station`).

- Na inicialização (app empacotado, Windows), se `updates.enabled` e `updates.checkOnStartup` estiverem ativos, ele checa o `latest.yml` do release mais recente.
- Se houver versão nova, mostra um banner na interface (não baixa sozinho). O usuário clica **Baixar** -> download com progresso -> **Reiniciar e instalar**.
- O auto-update instala pelo artefato NSIS apontado no `latest.yml` (`PS5-Interface-Setup-<versao>.exe`). Por isso, releases que devem disparar auto-update precisam incluir `latest.yml`, `.exe` e `.blockmap` (gerados por `npm run build` / `npm run release`).

## Scripts

| Comando | O que faz |
|---|---|
| `npm start` | Inicia o app (Electron, dev) |
| `npm run build` | Prepara payload + gera instalador NSIS |
| `npm run build:dir` | Build em pasta (sem instalador) |
| `npm run build:payload` | Só prepara o `release-payload/` |
| `npm run release` | Build NSIS + publica no GitHub (auto-update) |
| `npm run lint` / `lint:fix` | ESLint |
| `npm run format` / `format:check` | Prettier |
| `npm test` | Testes (`node --test`) |
| `npm run check` | lint + format:check + test |
| `npm run installer:dev` / `installer:build` | Instalador Tauri |

## Estrutura

```text
src/
  main/        # processo principal (Electron): IPC, scanners, biblioteca, emuladores, auto-update
  renderer/    # interface (HTML/CSS/JS)
  preload.cjs  # preload / bridge
build/         # scripts de build e assets do instalador NSIS
installer-tauri/ # instalador gráfico (Tauri + React)
data/          # dados locais (gerado em runtime; não versionado)
test/          # testes
requisites.md  # requisitos de emuladores por sistema
```

## Dados locais e privacidade

- `data/` guarda configuração, biblioteca, cache, capas, stats e perfis **localmente** (ignorado pelo git).
- Por padrão o diretório de dados é `data/` ao lado da raiz do projeto (dev) ou ao lado do executável/raiz portátil; pode ser sobrescrito com `EMU_DATA`. O `userData` do Electron fica em `data/electron/`.
- Nenhum dado pessoal é necessário para usar o projeto.

## Licença

[MIT](./LICENSE) — 2026 ManjarosV.

## 

Se puder deixar um elogio, ou uma estrela já ajuda muito á continuar o projeto :)
