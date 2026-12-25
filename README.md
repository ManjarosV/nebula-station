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
  <a href="https://github.com/ManjarosV/nebula-station/releases/latest">
    <img alt="Download" src="https://img.shields.io/badge/download-Nebula--Station--Setup--Windows.exe-7c5cff?style=for-the-badge">
  </a>
</p>

<p align="center">
  <img src="assets/nebula-video-primeiro-trecho-original.gif" alt="Demo do Nebula Station" width="900">
  <br/>
  <sub>Nebula Station em ação (Windows) — navegação real na interface.</sub>
</p>

---

## Sobre o projeto

**Nebula Station** é um launcher open-source que reúne jogos de PC e jogos retro (ROMs/emuladores) em uma única interface com navegação de console. O foco é "modo console" no PC: ligar, navegar pelo controle/teclado e jogar.

Este é o **repositório único** do projeto, unificando o desenvolvimento das versões **Windows** e **Linux** em um só lugar (histórico preservado).

## Destaques

- **Home estilo console**: jogos, apps e pastas com navegação por teclado/controle.
- **Biblioteca**: detecção automática (Steam + ROMs) e capas/arte.
- **Coleções e Troféus**: organização e acompanhamento.
- **RetroAchievements**: login integrado para emuladores compatíveis.
- **Otimizações (Windows)**: modo jogo, energia, limpeza de RAM e encerramento de processos em segundo plano.
- **Instalador Windows**: setup leve com atalho e desinstalador.

## Download

- **Windows (instalador):** [Nebula-Station-Setup-Windows.exe](https://github.com/ManjarosV/nebula-station/releases/latest)
- Releases: https://github.com/ManjarosV/nebula-station/releases

## Como rodar (dev)

Requisitos: **Node.js 20+** e npm.

```bash
npm install
npm start
```

## Build (Windows)

```bash
npm run build
```

O instalador (NSIS) é gerado via `electron-builder` (config em `package.json`). O projeto também inclui um instalador Tauri em `installer-tauri/`.

## Estrutura (visão rápida)

- `src/main` - processo principal (Electron): scanners, launchers, emuladores, auto-update.
- `src/preload` - bridge segura (IPC).
- `src/renderer` - UI (HTML/CSS/JS).
- `data/` - config e banco local.
- `assets/` - logos, capas e ícones.
- `installer-tauri/` - instalador (Tauri) para Windows.

## Scripts

- `npm start` - inicia o app
- `npm run dev` - inicia com `--dev`
- `npm run build` - build (electron-builder)
- `npm run lint` - lint
- `npm run format` - prettier
- `npm test` - testes (node --test)

## Contribuindo

Ideias, issues e PRs são bem-vindos. Para mudanças maiores, abra uma issue antes para alinhar o caminho.

## Licença

MIT — veja `LICENSE`.

## Créditos

- [ManjarosV](https://github.com/ManjarosV) (Windows)
- [isplay136](https://github.com/Isplay136) (Linux)
