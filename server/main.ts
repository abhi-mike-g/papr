// Entry point of the papr sync server (FR-144, DR-013): `bun server/main.ts`.
// Settings come from the environment; see config.ts.
import { createApp } from './app';
import { loadConfig } from './config';
import { closeDatabase, openDatabase } from './db';

function start(): void {
	const config = loadConfig(process.env);
	const db = openDatabase(config.dbPath);
	const app = createApp({ config, db, now: Date.now });
	const server = Bun.serve({ hostname: config.host, port: config.port, fetch: app.fetch });
	console.log(`papr-sync: listening on http://${server.hostname}:${server.port}`);

	const stop = async () => {
		await server.stop(); // lets requests in flight finish
		closeDatabase(db);
		process.exit(0);
	};
	process.on('SIGTERM', stop);
	process.on('SIGINT', stop);
}

try {
	start();
} catch (error) {
	console.error(`papr-sync: cannot start: ${error instanceof Error ? error.message : error}`);
	process.exit(1);
}
