import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

async function runCollector(league, args) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('collect-j1.mjs', import.meta.url)), `--league=${league}`, ...args], { env: process.env, stdio: 'inherit' });
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`${league.toUpperCase()}の収集に失敗しました。`)));
  });
}

export async function collectLeagues(args = [], run = runCollector) {
  if (args.some(arg => arg.startsWith('--league'))) throw new Error('リーグ別の取得にはcollect-j1.mjsの--league引数を使ってください。');
  const failures = [];
  // A failed league must not prevent the other league from collecting its daily data.
  for (const league of ['j1', 'j2']) {
    try { await run(league, args); } catch (error) { failures.push({ league, error }); }
  }
  return failures;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const failures = await collectLeagues(process.argv.slice(2));
    for (const { error } of failures) process.stderr.write(`${error.message}\n`);
    if (failures.length) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
