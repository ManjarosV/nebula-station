# AGENTS.md

Port de app Electron (upstream Nebula Station) para Linux. Leia inteiro antes de editar.

## Alvo
Linux (Arch) primário, X11 e Wayland. Windows é legado: manter compilando, não otimizar.

## Mapa
- main: `src/main/index.js`
- preload: `src/preload/index.js`
- renderer: `src/renderer/`
- abstração de SO: `src/platform/index.js` -> toda chamada de sistema passa aqui
- build: `package.json` -> `build.linux`
- ícones: `build/icons/16x16.png` .. `512x512.png`

## Regras - plataforma
1. Nunca API win32-only sem guard. Preferir guard/abstração em `src/platform/index.js`; quando o módulo for inerentemente de plataforma (ex.: `system/*.js`), manter guard local explícito e documentado.
2. Import só-win32: `optionalDependencies` + carregamento condicional (`optionalRequire()` / `createRequire` em try/catch).
3. Paths via `app.getPath('userData')` e `path.join`. Nunca barra na mão, nunca `path.win32`.
4. Abrir externo só com `platform.openExternal()` (`xdg-open` -> `gio open` -> `shell.openExternal`).
5. Sem `backgroundMaterial/mica`. `frame:false` + `backgroundColor` opaco, sempre via `windowOptions()`.
6. Autostart só via `~/.config/autostart/<slug>.desktop` (`setAutostart`). Não usar `setLoginItemSettings`.
7. Dependência nativa nova = rodar `npx electron-rebuild` e confirmar que está no `postinstall`.

## Regras - build
8. electron-builder: targets AppImage + pacman. Nunca nsis no target Linux, nunca `build.win` obrigatório para Linux.
9. Bloco linux precisa de category, maintainer, icon 16..512 e StartupWMClass.
10. Não remover o crédito ao upstream no README. Se a licença for GPL, o fork continua GPL.

## Regras - processo
11. Mudança mínima. Não reformatar arquivo inteiro nem refatorar o que já roda.
12. Um tema por commit. Mensagem no imperativo, escopo no prefixo (ex.: `platform: troca start por xdg-open`).
13. Sem `git push --force` e sem commitar em main direto.
14. Se a API do Electron/electron-builder não estiver clara, checar doc real antes de escrever.

## Comandos
- rodar: `npm start`
- rodar com CDP: `npm run start:debug` (depois: `npm run shot`)
- verificar: `npm run check` (= tsc --noEmit && eslint . && vitest run) [se configurado no projeto]
- dry run de build: `npm run build:linux:dir`

## Pronto =
`npm run check` verde (quando existir) + build Linux sem erro + smoke test manual do fluxo afetado. Sem isso, não dizer "pronto".

## Limitações conhecidas (honestas)
- Wayland puro: foco/fullscreen automático da janela do jogo é best-effort. X11/XWayland usa `xdotool`/`wmctrl`; Wayland tenta `swaymsg` (Sway/wlroots) e `hyprctl` (Hyprland) por PID. Em compositores sem suporte, o jogo pode abrir sem foco/fullscreen automático (limitação do protocolo Wayland sem xdg-activation).
- Áudio handoff no Linux: detecta áudio ativo via PipeWire/Pulse (`pactl` ou `pw-dump`) quando disponíveis; se indisponível, cai em fallback por tempo/foco (não bloqueia). Pode não detectar casos edge (ex.: sandbox/Flatpak com PID diferente do processo rastreado).
- Auto-update permanece focado no Windows (NSIS). Linux: atualizar por pacote/release.

## Não fazer
- Não criar `src/platform2`, `src/utils/os.js` ou similares: é `src/platform/index.js`.
- Não instalar pacote para algo que xdg-open/gio/npm já resolve.
- Não mexer em `dist/`, `release/`, `shots/`, `node_modules/`.
- Não apagar arquivo do upstream sem registrar o motivo no commit.
