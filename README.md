# Nebula Station

<p align="center">
  <b>Uma central de jogos para PC com visual de console.</b><br/>
  Detecta seus jogos instalados e ROMs automaticamente, organiza tudo numa interface estilo PS5 e abre seus jogos num clique.
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-0a84ff">
  <img alt="Stack" src="https://img.shields.io/badge/stack-Electron%20%2B%20Node.js-7c5cff">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-2ea043">
  <img alt="Version" src="https://img.shields.io/badge/version-0.10.5-8a8f98">
</p>

---

## O que Ã©

**Nebula Station** Ã© um launcher open-source para Windows que reÃºne seus jogos de PC e jogos de emuladores em uma Ãºnica interface, inspirada na navegaÃ§Ã£o de console (estilo PS5).

Feito para quem quer uma experiÃªncia de "modo console" no PC: ligar, navegar pelo controle/teclado e jogar â€” sem ficar caÃ§ando atalho em pasta.

## Funcionalidades

- **DetecÃ§Ã£o automÃ¡tica de jogos de PC**: lÃª bibliotecas instaladas (Steam, Epic, GOG, Ubisoft Connect, EA App, Battle.net, Amazon Games, Riot) e importa atalhos (.lnk/.url) de Desktop/Menu Iniciar/pasta configurada. Sem cadastro manual.
- **DetecÃ§Ã£o de jogos retro/emulados (ROMs)**: escaneia as pastas de ROM configuradas por sistema e tambÃ©m detecta automaticamente pastas comuns de ROMs/emuladores (ex.: `Emulation/roms`, `ROMs`, `RetroArch/...`) sem varredura cega do disco inteiro.
- **Escanear jogos novos**: botÃ£o dedicado para procurar novos jogos de PC + retro e adicionar Ã  biblioteca na hora.
- **Interface estilo PS5**: navegaÃ§Ã£o por cards, coleÃ§Ãµes, biblioteca, tela de detalhes, temas e animaÃ§Ãµes.
- **Boot animado**: logo PlayStation minimalista com glow e explosÃ£o de partÃ­culas ao entrar.
- **Controle**: suporte a controle (XInput/Xbox, DualShock 4, DualSense via node-hid).
- **Capas/arte**: download de capas e uso de Ã­cone/arte do jogo.
- **Perfis, conquistas RetroAchievements, configuraÃ§Ãµes e modo console**.
- **Instalador Windows (NSIS)**: instalaÃ§Ã£o com atalho e desinstalador.

## Requisitos

- **Windows 10/11 (x64)**
- **Node.js 20+** (recomendado) e npm
- Para rodar ROMs: os emuladores correspondentes (veja [`requisites.md`](./requisites.md))

## Como rodar (desenvolvimento)

```powershell
git clone https://github.com/ManjarosV/nebula-station.git
cd nebula-station
npm install
npm start
```

Se o Electron falhar com erro `--disable-source-maps is not allowed in NODE_OPTIONS`:

```powershell
$env:NODE_OPTIONS=""
npm start
```

## Como gerar o instalador (Windows)

```powershell
npm run build
```

O instalador NSIS Ã© gerado em `dist/` (ex.: `Nebula-Station-Setup-<versÃ£o>.exe`).

Para gerar apenas o diretÃ³rio empacotado (sem instalador):

```powershell
npm run build:dir
```

## Scripts Ãºteis

| Comando | O que faz |
|---|---|
| `npm start` | Inicia o app em modo dev |
| `npm run build` | Gera o instalador NSIS (Windows) |
| `npm run build:dir` | Gera build em pasta (sem instalador) |
| `npm test` | Roda os testes (`node --test`) |
| `npm run lint` | Lint (ESLint) |
| `npm run format` | Formata (Prettier) |

## Estrutura do projeto

```text
src/
  main/        # processo principal (Electron), IPC, scanners, biblioteca
  renderer/    # interface (HTML/CSS/JS)
  preload/     # bridge segura
build/         # scripts de build e branding do instalador
data/          # dados locais (config/biblioteca/cache) - nÃ£o versionado
test/          # testes
requisites.md  # requisitos dos emuladores por sistema
```

## Privacidade e dados locais

A pasta `data/` guarda configuraÃ§Ãµes, biblioteca e cache **localmente**. Esses arquivos sÃ£o ignorados pelo git por padrÃ£o (nÃ£o sÃ£o publicados). Nenhum dado pessoal Ã© necessÃ¡rio para usar o projeto.

## LicenÃ§a

[MIT](./LICENSE) Â© 2026 ManjarosV

## Autor

**ManjarosV**

---
Se este projeto te ajudou, uma estrela no repositÃ³rio ajuda muito.
