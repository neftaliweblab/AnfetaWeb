const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const sourceDir = path.join(root, 'windows-companion');
const csFile = path.join(sourceDir, 'AnfetaHotkeyCompanion.cs');
const exeFile = path.join(sourceDir, 'AnfetaHotkeyCompanion.exe');
const outputZip = path.join(root, 'public', 'downloads', 'anfeta-companion.zip');

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function findCsc() {
  const windir = process.env.WINDIR || 'C:\\Windows';
  const candidates = [
    path.join(windir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(windir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('No se encontró csc.exe (.NET Framework 4.x) para compilar el complemento.');
}

function compileExe() {
  const csc = findCsc();
  execFileSync(
    csc,
    [
      '/nologo',
      '/optimize+',
      '/target:winexe',
      '/out:' + exeFile,
      '/r:System.dll',
      '/r:System.Drawing.dll',
      '/r:System.Windows.Forms.dll',
      '/r:System.Web.Extensions.dll',
      csFile,
    ],
    { stdio: 'inherit' }
  );
}

function pack() {
  compileExe();

  const packageFiles = [
    'AnfetaHotkeyCompanion.exe',
    'Instalar-ANFETA-Atajos.cmd',
    'Desinstalar-ANFETA-Atajos.cmd',
    'LEEME.txt',
  ];

  const local = [];
  const central = [];
  let offset = 0;

  for (const name of packageFiles) {
    const fullPath = path.join(sourceDir, name);
    if (!fs.existsSync(fullPath)) {
      throw new Error('Falta archivo del complemento: ' + name);
    }
    const filename = Buffer.from(name, 'utf8');
    const data = fs.readFileSync(fullPath);
    const compressed = zlib.deflateRawSync(data);
    const crc = crc32(data);

    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(filename.length, 26);
    local.push(header, filename, compressed);

    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0x800, 8);
    record.writeUInt16LE(8, 10);
    record.writeUInt16LE(33, 14);
    record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(compressed.length, 20);
    record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(filename.length, 28);
    record.writeUInt32LE(offset, 42);
    central.push(record, filename);
    offset += header.length + filename.length + compressed.length;
  }

  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(packageFiles.length, 8);
  end.writeUInt16LE(packageFiles.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);

  const archive = Buffer.concat([...local, directory, end]);
  fs.mkdirSync(path.dirname(outputZip), { recursive: true });
  fs.writeFileSync(outputZip, archive);
  console.log(`OK Complemento Windows empaquetado: ${packageFiles.length} archivos, ${archive.length} bytes -> ${outputZip}`);
  return { output: outputZip, names: packageFiles };
}

if (require.main === module) pack();
module.exports = { pack, compileExe };
