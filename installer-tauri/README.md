# Nebula Station Setup (Tauri)

Aplicativo de setup (executável único). Não há instalador em volta dele: rode o `.exe` direto.

## Artefato final

- `Nebula-Station-Setup.exe` (cópia de entrega na raiz deste projeto)
- Build original: `src-tauri\target\release\nebula-station-setup.exe`

## Uso

1. Execute `Nebula-Station-Setup.exe`.
2. Escolha a pasta/opções e clique em **Instalar**.
3. O próprio app copia os arquivos e cria os atalhos (sem etapa extra de instalação).

## Desenvolvimento

```powershell
npm install
npm run tauri dev
```

## Build (release, sem bundle/NSIS)

```powershell
npm run build
npx tauri build --no-bundle
```

Saída: `src-tauri\target\release\nebula-station-setup.exe`.
