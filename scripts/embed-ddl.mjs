// Démo : recopie la migration générée par drizzle-kit (dossier .ddl) dans src/demo/sql/app.ts, chargé au démarrage.
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const file = readdirSync(".ddl").find((f) => f.endsWith(".sql"));
const sql = readFileSync(`.ddl/${file}`, "utf8").replaceAll("--> statement-breakpoint", "").replaceAll("`", "\`");
writeFileSync("src/demo/sql/app.ts", `/** Démo : tables de l'application, générées depuis src/lib/db/schema.ts (npm run demo:ddl). */\nexport const APP_DDL = String.raw\`${sql}\`;\n`);
rmSync(".ddl", { recursive: true, force: true });
console.log("src/demo/sql/app.ts mis à jour");
