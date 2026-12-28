const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const parser = require('./excel_parser');

const RENDER_URL = process.env.RENDER_URL || 'https://lista-rpuy.onrender.com';

async function uploadToRender(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error('No se encontró el archivo Excel a subir: ' + filePath);
  }

  const fileName = path.basename(filePath);
  const fileStats = fs.statSync(filePath);
  const fileBytes = fs.readFileSync(filePath);

  console.log(`Subiendo "${fileName}" (${(fileBytes.length / 1024).toFixed(1)} KB) a ${RENDER_URL}...`);

  const form = new FormData();
  form.append('excel', new Blob([fileBytes]), fileName);

  const res = await fetch(`${RENDER_URL}/api/upload`, {
    method: 'POST',
    body: form
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Error ${res.status}: ${errorText}`);
  }

  const json = await res.json();
  return {
    ...json,
    localFile: filePath,
    localModified: fileStats.mtime
  };
}

/**
 * Copy Excel to project root and push to GitHub so Render keeps the latest prices across restarts.
 */
function syncToGitHub(filePath) {
  const gitDir = path.join(__dirname, '.git');
  if (!fs.existsSync(gitDir)) {
    console.log('ℹ️  No se detectó repositorio Git en ' + __dirname + '; se omitió el respaldo en GitHub.');
    return false;
  }

  const fileName = path.basename(filePath);
  const destPath = path.join(__dirname, fileName);

  try {
    if (path.resolve(filePath).toLowerCase() !== path.resolve(destPath).toLowerCase()) {
      fs.copyFileSync(filePath, destPath);
      console.log(`📋 Copia local actualizada: ${destPath}`);
    }

    execFileSync('git', ['add', fileName], { cwd: __dirname, stdio: 'pipe' });

    const status = execFileSync('git', ['status', '--porcelain', fileName], {
      cwd: __dirname,
      encoding: 'utf-8'
    }).trim();

    if (!status) {
      console.log('ℹ️  GitHub ya tiene esta misma versión del Excel (sin cambios nuevos).\n');
      return true;
    }

    console.log('☁️  Guardando Excel en GitHub para que no se pierda al reiniciar Render...');
    const now = new Date();
    const dateLabel = now.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    execFileSync('git', ['commit', '-m', `chore: actualizar precios desde Excel (${dateLabel})`], {
      cwd: __dirname,
      stdio: 'pipe'
    });
    execFileSync('git', ['push'], { cwd: __dirname, stdio: 'inherit' });
    console.log('✅ ¡Respaldado en GitHub! Render conservará estos precios aunque se suspenda.\n');
    return true;
  } catch (err) {
    console.warn('\n⚠️  No se pudo guardar automáticamente en GitHub:', err.message);
    console.warn('   Los precios quedaron cargados en vivo, pero podrían revertirse si Render se suspende.\n');
    return false;
  }
}

// CLI runner
async function main() {
  console.log('============================================================');
  console.log('  ACTUALIZADOR AUTOMÁTICO DE PRECIOS A LA WEB (RENDER)');
  console.log(`  Destino: ${RENDER_URL}`);
  console.log('============================================================\n');

  try {
    const targetFile = parser.findExcelFile(__dirname);
    if (!targetFile) {
      console.error('❌ ERROR: No se encontró Tablet ultima.xlsx ni Tablet ultima.xls');
      console.error('   Buscado en: D:\\DATOS\\Trabajo y en ' + __dirname);
      process.exit(1);
    }

    console.log(`📂 Archivo detectado: ${targetFile}`);
    const result = await uploadToRender(targetFile);

    console.log('\n✅ ¡ÉXITO! Los precios fueron actualizados online en vivo:');
    console.log(`   - Artículos procesados: ${result.totalProducts}`);
    console.log(`   - Archivo: ${result.fileName}`);
    console.log(`   - Catálogo web: ${RENDER_URL}`);
    console.log(`   - Lista WhatsApp: ${RENDER_URL}/lista.html\n`);

    syncToGitHub(targetFile);
    console.log('============================================================');
  } catch (err) {
    console.error('\n❌ ERROR AL SINCRONIZAR:', err.message);
    console.log('Verifique su conexión a internet y vuelva a intentar.');
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  uploadToRender,
  RENDER_URL
};
