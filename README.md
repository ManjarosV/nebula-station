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

---

## Sobre o projeto

**Nebula Station** é um launcher open-source que reúne jogos de PC e jogos retro (ROMs/emuladores) em uma única interface com navegação de console. O foco é "modo console" no PC: ligar, navegar pelo controle/teclado e jogar.

Este é o **repositório único** do projeto, unificando o desenvolvimento das versões **Windows** e **Linux** em uma base só (cross-platform).

- **Windows:** [ManjarosV](https://github.com/ManjarosV)
- **Linux:** [isplay136](https://github.com/Isplay136)

## O que faz

- **Jogos de PC (auto-detecção):**
  - Windows: bibliotecas/launchers (Steam, Epic, GOG, Ubisoft Connect, EA App, Battle.net, Amazon Games, Riot) e atalhos `.lnk`/`.url`.
  - Linux: bibliotecas Steam (`~/.steam/steam`, `~/.local/share/Steam`, Flatpak/Snap) e atalhos `.desktop` do sistema/usuário (inclui exports Flatpak).
- **Jogos retro (ROMs):** escaneia pastas de ROM configuradas por sistema e detecta pastas comuns (`Emulation/roms`, `ROMs`, `RetroArch/...`).
- **Scan manual:** botão para procurar jogos novos (PC + retro) e adicionar na hora.
- **Interface estilo PS5:** home com cards, biblioteca, coleções, tela de detalhes, temas e animações.
- **Controle:** XInput/Xbox, DualShock 4 e DualSense (via `node-hid`), navegação por teclado.
- **Capas/arte:** busca/download de capas e arte (IGDB/RAWG/Steam, conforme configuração); ícone do executável quando disponível.
- **Perfis, favoritos, coleções, tempo de jogo, RetroAchievements** (configurável).
- **Overlay / console mode:** atalho para abrir overlay; modo console (`--console-mode` ou `EMU_CONSOLE_MODE=1`).

## Como executar no Windows

### Usuário final
1. Baixe na página de [Releases](https://github.com/ManjarosV/nebula-station/releases/latest).
2. Escolha um instalador:
   - **`Nebula-Station-Setup-vX.Y.Z.exe`** — instalador Tauri (recomendado para instalação manual).
   - **`PS5-Interface-Setup-vX.Y.Z.exe`** — instalador NSIS (electron-builder; usado pelo auto-update in-app).
3. Execute o instalador e abra o **Nebula Station** pelo atalho.

Requisitos: Windows 10/11 x64. Para rodar ROMs, os emuladores de cada sistema precisam estar instalados (veja `requisites.md`).

### Via source (desenvolvimento)
Requisitos: **Node.js >= 20**, npm, Windows 10/11.

```powershell
git clone https://github.com/ManjarosV/nebula-station.git
cd nebula-station
npm install
npm start
```

## Como executar no Linux (Arch / geral)

### Via source (recomendado)
Requisitos: **Node.js >= 20**, npm e ambiente gráfico. Para controle DualShock/DualSense via USB pode ser necessário regra udev (node-hid).

```bash
git clone https://github.com/ManjarosV/nebula-station.git
cd nebula-station
npm install
npm start
```

Notas (Linux):
- O scan de jogos busca apps/atalhos em `/usr/share/applications`, `~/.local/share/applications`, `~/.local/share/Steam` e `~/Games` (além de pastas configuradas). O scan de ROMs usa as pastas em `config.emulators.roms`.
- Ícones de apps Linux são resolvidos via `.desktop` (`Icon=`) / tema do sistema (best-effort).
- Jogos nativos/Steam/flatpak são lançados diretamente (`steam://`, `heroic://`, executável/`.desktop`).
- Handoff de foco/fullscreen no Linux é best-effort: X11/XWayland usa `xdotool`/`wmctrl` quando disponíveis; em Wayland puro tenta integração com compositor (Sway/`swaymsg`, Hyprland/`hyprctl`) por PID.
- Handoff de áudio no Linux detecta áudio ativo via PipeWire/Pulse (`pactl` ou `pw-dump`) quando disponíveis; se indisponível, cai em fallback por tempo/foco.
- Auto-update (NSIS/GitHub Releases) permanece focado no Windows; no Linux prefira atualizar por pacote/release.

### Build de pacote no Linux

```bash
# Gera AppImage e .deb (requer dependências do electron-builder no sistema)
npm run build:linux

# Build em pasta (sem empacotar)
npm run build:linux:dir
```

> Dica para Arch: para distribuição "nativa" o ideal é um pacote AUR que use o Electron do sistema ou empacote o AppImage.

## Build (Windows)

```powershell
# Instalador NSIS (electron-builder)
npm run build

# Build em pasta (sem instalador)
npm run build:dir

# Publicar release NSIS (auto-update)
npm run release
```

Build do instalador Tauri (setup gráfico):

```powershell
npm run installer:dev     # modo dev
npm run installer:build   # gera o setup (requer toolchain Rust/Tauri)
```

## Atualização (auto-update)

O app usa `electron-updater` com provider GitHub (`ManjarosV/nebula-station`).

- Na inicialização (app empacotado, Windows), se `updates.enabled` e `updates.checkOnStartup` estiverem ativos, ele checa o `latest.yml` do release mais recente.
- Se houver versão nova, mostra um banner na interface (não baixa sozinho). O usuário clica **Baixar** -> download com progresso -> **Reiniciar e instalar**.
- O auto-update instala pelo artefato NSIS apontado no `latest.yml`.

## Scripts

| Comando | O que faz |
|---|---|
| `npm start` | Inicia o app (Electron, dev) |
| `npm run build` | Prepara payload + gera instalador NSIS (Windows) |
| `npm run build:dir` | Build em pasta (Windows, sem instalador) |
| `npm run build:linux` | Build Linux (AppImage + deb) |
| `npm run build:linux:dir` | Build Linux em pasta |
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
  preload/     # preload / bridge
  platform/    # abstrações por plataforma (Win/Linux)
build/         # scripts de build e assets do instalador
installer-tauri/ # instalador gráfico (Tauri + React)
data/          # dados locais (gerado em runtime; não versionado)
test/          # testes
docs/          # documentação (mapa do projeto, releases)
requisites.md  # requisitos de emuladores por sistema
```

Documentação rápida:
- [`docs/PROJECT-MAP.md`](./docs/PROJECT-MAP.md) — mapa do projeto (onde fica cada coisa).
- [`docs/RELEASES.md`](./docs/RELEASES.md) — releases Windows/Linux e histórico espelhado.

## Colaboração (fluxo de trabalho)

Repositório único para os dois mantenedores. Fluxo recomendado:

```bash
# pegar atualizações
git pull origin main

# criar uma branch para sua mudança
git checkout -b feat/minha-mudanca

# trabalhar, commitar e enviar
git add -A
git commit -m "feat: descreva a mudança"
git push -u origin feat/minha-mudanca
```

Depois abra um Pull Request (ou combine push direto no `main` quando fizer sentido). Mantenha as mudanças de plataforma guardadas (Win/Linux) e rode `npm test` / `npm run check` antes de enviar.

## Dados locais e privacidade

- `data/` guarda configuração, biblioteca, cache, capas, stats e perfis **localmente** (ignorado pelo git).
- Por padrão o diretório de dados é `data/` ao lado da raiz do projeto (dev) ou ao lado do executável/raiz portátil; pode ser sobrescrito com `EMU_DATA`. O `userData` do Electron fica em `data/electron/`.
- Nenhum dado pessoal é necessário para usar o projeto.

## Licença

[MIT](./LICENSE) — 2026 ManjarosV.

Se puder deixar uma estrela no repositório, ajuda muito o projeto :)
