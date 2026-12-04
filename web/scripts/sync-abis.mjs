// Copia as ABIs compiladas pelo Foundry (contracts/out) para src/abis.ts.
// Uso: (cd ../contracts && forge build) && npm run abis
import { readFileSync, writeFileSync } from "node:fs";

const names = ["IdentityRegistry", "AttestationRegistry", "ComplianceModule", "PermissionedQuotaToken", "SecondaryMarket"];
let out = "// Gerado por scripts/sync-abis.mjs a partir de contracts/out. Não editar à mão.\n\n";
for (const n of names) {
  const { abi } = JSON.parse(readFileSync(new URL(`../../contracts/out/${n}.sol/${n}.json`, import.meta.url), "utf8"));
  out += `export const ${n[0].toLowerCase() + n.slice(1)}Abi = ${JSON.stringify(abi, null, 2)} as const;\n\n`;
}
writeFileSync(new URL("../src/abis.ts", import.meta.url), out);
console.log("ABIs atualizadas em src/abis.ts");
