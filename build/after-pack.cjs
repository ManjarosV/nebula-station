const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
const PRODUCT_NAME = (pkg.build && pkg.build.productName) || pkg.productName || 'Nebula Station';
const RCEDIT_PATH = path.join(ROOT_DIR, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
const ICON_CANDIDATES = [
  path.join(ROOT_DIR, 'src', 'ps5-interface-icon.ico'),
  path.join(ROOT_DIR, 'src', 'icon.ico'),
];
const ICON_PATH = ICON_CANDIDATES.find((p) => fs.existsSync(p)) || ICON_CANDIDATES[0];

const findExecutable = (outputDir) =>
  fs.readdirSync(outputDir).find((fileName) => /\.exe$/i.test(fileName));

exports.default = async (context) => {
  const exeName = findExecutable(context.appOutDir);
  if (!exeName) return;
  const executablePath = path.join(context.appOutDir, exeName);
  const version = context.packager.appInfo.version;
  if (!fs.existsSync(RCEDIT_PATH) || !fs.existsSync(ICON_PATH)) return;
  execFileSync(RCEDIT_PATH, [
    executablePath,
    '--set-icon',
    ICON_PATH,
    '--set-requested-execution-level',
    'requireAdministrator',
    '--set-file-version',
    version,
    '--set-product-version',
    version,
    '--set-version-string',
    'ProductName',
    PRODUCT_NAME,
    '--set-version-string',
    'FileDescription',
    PRODUCT_NAME,
  ]);
};
