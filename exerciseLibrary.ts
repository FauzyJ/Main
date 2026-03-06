import { normalizePath } from "obsidian";
import type FitnessAnalyticsPlugin from "./main";

export const BROAD_GROUPS = ["peito", "costas", "pernas", "ombros", "braços", "core", "não classificado"] as const;
export type BroadGroup = (typeof BROAD_GROUPS)[number];

export const SPECIFIC_MUSCLES = [
	"panturrilha",
	"quadríceps",
	"posterior de coxa",
	"glúteos",
	"bíceps",
	"tríceps",
	"deltoide anterior",
	"deltoide lateral",
	"deltoide posterior",
	"peitoral superior",
	"peitoral médio",
	"peitoral inferior",
	"dorsal",
	"trapézio",
	"lombar",
	"abdômen",
	"não classificado",
] as const;
export type SpecificMuscle = (typeof SPECIFIC_MUSCLES)[number];

export interface ExerciseLibraryEntry {
	name: string;
	aliases: string[];
	primaryMuscle: string;
	secondaryMuscles: string[];
	broadGroup: string;
	equipment: string;
	category: string;
}

export const SPECIFIC_TO_BROAD: Record<string, BroadGroup> = {
	"panturrilha": "pernas",
	"quadríceps": "pernas",
	"posterior de coxa": "pernas",
	"glúteos": "pernas",
	"bíceps": "braços",
	"tríceps": "braços",
	"deltoide anterior": "ombros",
	"deltoide lateral": "ombros",
	"deltoide posterior": "ombros",
	"peitoral superior": "peito",
	"peitoral médio": "peito",
	"peitoral inferior": "peito",
	"dorsal": "costas",
	"trapézio": "costas",
	"lombar": "core",
	"abdômen": "core",
};

function normalizeText(value: string): string {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function sanitizeEntry(entry: ExerciseLibraryEntry): ExerciseLibraryEntry {
	const primary = entry.primaryMuscle?.trim() || "não classificado";
	const mapped = SPECIFIC_TO_BROAD[primary];
	const broad = (entry.broadGroup?.trim() || mapped || "não classificado") as BroadGroup;

	return {
		name: entry.name.trim(),
		aliases: (entry.aliases ?? []).map((a) => a.trim()).filter(Boolean),
		primaryMuscle: primary,
		secondaryMuscles: (entry.secondaryMuscles ?? []).map((m) => m.trim()).filter(Boolean),
		broadGroup: broad,
		equipment: entry.equipment?.trim() || "",
		category: entry.category?.trim() || "",
	};
}

export class ExerciseLibraryService {
	private plugin: FitnessAnalyticsPlugin;
	private entries: ExerciseLibraryEntry[] = [];

	constructor(plugin: FitnessAnalyticsPlugin) {
		this.plugin = plugin;
	}

	private get libraryPath(): string {
		return normalizePath(`${this.plugin.manifest.dir}/data/exerciseLibrary.json`);
	}

	private async ensureFolderExists(path: string): Promise<void> {
		const adapter = this.plugin.app.vault.adapter;
		const segments = path.split("/");
		let current = "";
		for (const segment of segments) {
			current = current ? `${current}/${segment}` : segment;
			if (!(await adapter.exists(current))) {
				await adapter.mkdir(current);
			}
		}
	}

	async load(): Promise<void> {
		const adapter = this.plugin.app.vault.adapter;
		if (!(await adapter.exists(this.libraryPath))) {
			await this.ensureFolderExists(normalizePath(`${this.plugin.manifest.dir}/data`));
			await adapter.write(this.libraryPath, "[]");
		}

		try {
			const raw = await adapter.read(this.libraryPath);
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) {
				this.entries = parsed
					.filter((entry): entry is ExerciseLibraryEntry => !!entry && typeof entry.name === "string")
					.map((entry) => sanitizeEntry(entry));
			} else {
				this.entries = [];
			}
		} catch {
			this.entries = [];
		}
	}

	async save(): Promise<void> {
		const adapter = this.plugin.app.vault.adapter;
		await this.ensureFolderExists(normalizePath(`${this.plugin.manifest.dir}/data`));
		await adapter.write(this.libraryPath, JSON.stringify(this.entries, null, 2));
	}

	getEntries(): ExerciseLibraryEntry[] {
		return this.entries.map((entry) => ({ ...entry, aliases: [...entry.aliases], secondaryMuscles: [...entry.secondaryMuscles] }));
	}

	async upsert(entry: ExerciseLibraryEntry): Promise<void> {
		const sanitized = sanitizeEntry(entry);
		const normalizedName = normalizeText(sanitized.name);
		const index = this.entries.findIndex((item) => normalizeText(item.name) === normalizedName);
		if (index >= 0) {
			this.entries[index] = sanitized;
		} else {
			this.entries.push(sanitized);
		}
		await this.save();
	}

	async deleteByName(name: string): Promise<void> {
		const normalized = normalizeText(name);
		this.entries = this.entries.filter((entry) => normalizeText(entry.name) !== normalized);
		await this.save();
	}

	findMatch(exerciseName: string): ExerciseLibraryEntry | null {
		const normalizedExercise = normalizeText(exerciseName);
		for (const entry of this.entries) {
			const candidates = [entry.name, ...entry.aliases].map(normalizeText);
			if (candidates.includes(normalizedExercise)) return entry;
			if (candidates.some((candidate) => candidate.includes(normalizedExercise) || normalizedExercise.includes(candidate))) {
				return entry;
			}
		}
		return null;
	}
}
