import esbuild from "esbuild";
import process from "node:process";
import builtins from "builtin-modules";

const banner =
	"/* eslint-disable */\n" +
	"// Este arquivo foi gerado automaticamente pelo build.\n";

const prod = process.argv[2] === "production";

const context = await esbuild.context({
	banner: {
		js: banner,
	},
	entryPoints: ["main.ts"],
	bundle: true,
	format: "cjs",
	target: "es2018",
	platform: "node",
	sourcemap: prod ? false : "inline",
	treeShaking: true,
	outfile: "main.js",
	external: [
		"obsidian",
		"electron",
		"@codemirror/autocomplete",
		"@codemirror/collab",
		"@codemirror/commands",
		"@codemirror/language",
		"@codemirror/lint",
		"@codemirror/search",
		"@codemirror/state",
		"@codemirror/view",
		"@lezer/common",
		"@lezer/highlight",
		"@lezer/lr",
		...builtins,
	],
	logLevel: "info",
});

if (prod) {
	await context.rebuild();
	await context.dispose();
	process.exit(0);
}

await context.watch();
console.log("Aguardando alterações...");
