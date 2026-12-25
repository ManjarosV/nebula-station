# Releases (Windows + Linux)

O repo unificado publica as releases em: https://github.com/ManjarosV/nebula-station/releases

## O que tem em cada release

- **Windows:** instalador/artefatos Windows (ex.: `Nebula-Station-Setup-*.exe` / NSIS quando aplicável). Auto-update do app aponta para este repo.
- **Linux (AppImage/deb):** builds Linux portadas do trabalho do @isplay136 (Nebula) e registradas/espelhadas aqui para manter tudo em um lugar só.

## Releases Linux espelhadas (histórico preservado)

As versões Linux `v0.10.6` até `v0.10.23` foram registradas neste repo unificado com referência ao commit de origem preservado no histórico.

- `v0.10.6` a `v0.10.18`: assets Linux (AppImage + .deb + `latest-linux.yml`) espelhados aqui.
- `v0.10.19`: `.deb` + `latest-linux.yml` recuperados; AppImage pode estar ausente (fonte original ficou indisponível durante o espelhamento).
- `v0.10.20` a `v0.10.23`: releases registradas com notas e commit de origem preservado (binários originais não estavam mais acessíveis na fonte no momento do espelhamento).

> A fonte original Linux foi `Isplay136/Nebula` (créditos preservados). O código-fonte dessas versões está preservado no histórico git deste repo unificado.

## Como publicar nova release (resumo)

1. Atualizar versão em `package.json`.
2. Gerar build:
   - Windows: `npm run build` (NSIS) / instalador Tauri (`npm run installer:build`).
   - Linux: `npm run build:linux` (AppImage + deb).
3. Criar tag `vX.Y.Z` no commit certo e publicar a release no GitHub com os artefatos.
4. Confirmar `latest.yml` (Windows auto-update) aponta para o artefato correto.

Obs.: o workflow `.github/workflows/release-linux.yml` está **manual (workflow_dispatch)** para evitar runs automáticos por tag.