import { App, TAbstractFile, TFile, TFolder, parseYaml } from "obsidian";
import type { ExerciseLibraryService } from "./exerciseLibrary";
import { SPECIFIC_TO_BROAD } from "./exerciseLibrary";
import type { FitnessAnalyticsSettings } from "./settings";

export const BROAD_GROUP_KEYS = ["peito", "costas", "pernas", "ombros", "braços", "core"] as const;
export type BroadGroupKey = (typeof BROAD_GROUP_KEYS)[number];

export interface ExerciseEntry {
	name?: string;
	muscle?: string;
	sets?: number;
	reps?: number;
	weight?: number;
}

export interface WorkoutEntry {
	filePath: string;
	date: Date;
	durationMin: number;
	exercises: ExerciseEntry[];
}

export interface UnknownExerciseSummary {
	name: string;
	occurrences: number;
}

export interface ParseWarning {
	filePath: string;
	message: string;
}

export interface AggregatedStats {
	workouts: number;
	totalDuration: number;
	totalSets: number;
	totalRepetitions: number;
	totalExercises: number;
	muscleSets: Record<BroadGroupKey, number>;
}

export interface DashboardStats {
	periodDays: 7 | 30;
	current: AggregatedStats;
	previous: AggregatedStats;
	unknownExercises: UnknownExerciseSummary[];
	warnings: ParseWarning[];
}

function createEmptyMuscleSets(): Record<BroadGroupKey, number> {
	return {
		peito: 0,
		costas: 0,
		pernas: 0,
		ombros: 0,
		braços: 0,
		core: 0,
	};
}

function emptyStats(): AggregatedStats {
	return {
		workouts: 0,
		totalDuration: 0,
		totalSets: 0,
		totalRepetitions: 0,
		totalExercises: 0,
		muscleSets: createEmptyMuscleSets(),
	};
}

function normalizeText(value: string): string {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function normalizeBroadGroup(group: string | undefined): BroadGroupKey | null {
	if (!group) return null;
	const raw = normalizeText(group);
	const map: Record<string, BroadGroupKey> = {
		peito: "peito",
		costas: "costas",
		pernas: "pernas",
		ombros: "ombros",
		bracos: "braços",
		"braços": "braços",
		core: "core",
	};
	return map[raw] ?? null;
}

function coerceNumber(value: unknown): number {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string") {
		const parsed = Number(value);
		return Number.isFinite(parsed) ? parsed : 0;
	}
	return 0;
}

function extractExercisesYamlBlock(content: string): string | null {
	const withoutFrontmatter = content.replace(/^---[\s\S]*?---\s*/m, "");
	const lines = withoutFrontmatter.split(/\r?\n/);
	const startIndex = lines.findIndex((line) => /^exercises:\s*$/i.test(line.trim()));
	if (startIndex < 0) return null;

	const blockLines: string[] = ["exercises:"];
	for (let i = startIndex + 1; i < lines.length; i += 1) {
		const line = lines[i];
		const isIndented = /^\s+/.test(line);
		const isBlank = line.trim().length === 0;
		const startsListItem = /^\s*-\s+/.test(line);
		const startsTopLevel = /^\S.+:\s*/.test(line);

		if ((isIndented || startsListItem || isBlank) && !startsTopLevel) {
			blockLines.push(line);
			continue;
		}

		if (startsTopLevel) {
			break;
		}

		blockLines.push(line);
	}

	return blockLines.join("\n");
}

function extractExercisesFromContent(content: string): ExerciseEntry[] {
	const yamlBlock = extractExercisesYamlBlock(content);
	if (!yamlBlock) {
		return [];
	}

	const parsed = parseYaml(yamlBlock) as { exercises?: ExerciseEntry[] } | null;
	if (parsed?.exercises && Array.isArray(parsed.exercises)) {
		return parsed.exercises;
	}
	return [];
}

async function parseWorkoutFile(app: App, file: TFile): Promise<{ workout: WorkoutEntry | null; warning: ParseWarning | null }> {
	const content = await app.vault.cachedRead(file);
	const cache = app.metadataCache.getFileCache(file);
	const dateValue = cache?.frontmatter?.date;
	if (!dateValue) {
		return { workout: null, warning: null };
	}

	const date = new Date(String(dateValue));
	if (Number.isNaN(date.getTime())) {
		return {
			workout: null,
			warning: { filePath: file.path, message: "Data Inválida No Frontmatter." },
		};
	}

	const durationMin = coerceNumber(cache?.frontmatter?.duration_min);
	try {
		const exercises = extractExercisesFromContent(content);
		return {
			workout: {
				filePath: file.path,
				date,
				durationMin,
				exercises,
			},
			warning: null,
		};
	} catch {
		return {
			workout: {
				filePath: file.path,
				date,
				durationMin,
				exercises: [],
			},
			warning: {
				filePath: file.path,
				message: "Não Foi Possível Ler O Bloco YAML De Exercícios. Verifique A Indentação Do Bloco Exercises.",
			},
		};
	}
}

function aggregatePeriod(
	workouts: WorkoutEntry[],
	rangeStart: Date,
	rangeEnd: Date,
	exerciseLibrary: ExerciseLibraryService,
	unknownMap: Map<string, number>
): AggregatedStats {
	const stats = emptyStats();

	for (const workout of workouts) {
		if (workout.date < rangeStart || workout.date >= rangeEnd) continue;

		stats.workouts += 1;
		stats.totalDuration += workout.durationMin;

		for (const exercise of workout.exercises) {
			const sets = coerceNumber(exercise.sets);
			const reps = coerceNumber(exercise.reps);

			stats.totalSets += sets;
			stats.totalRepetitions += sets * reps;
			stats.totalExercises += 1;

			const exerciseName = exercise.name?.trim() ?? "";
			const found = exerciseName ? exerciseLibrary.findMatch(exerciseName) : null;
			let broad = normalizeBroadGroup(found?.broadGroup);

			if (!broad && found?.primaryMuscle) {
				broad = normalizeBroadGroup(SPECIFIC_TO_BROAD[found.primaryMuscle]);
			}

			if (!broad && exercise.muscle) {
				broad = normalizeBroadGroup(exercise.muscle) ?? normalizeBroadGroup(SPECIFIC_TO_BROAD[exercise.muscle]);
			}

			if (broad) {
				stats.muscleSets[broad] += sets;
			} else if (exerciseName) {
				unknownMap.set(exerciseName, (unknownMap.get(exerciseName) ?? 0) + 1);
			}
		}
	}

	return stats;
}

function startOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function collectMarkdownFiles(root: TFolder): TFile[] {
	const files: TFile[] = [];
	const stack: TAbstractFile[] = [...root.children];

	while (stack.length > 0) {
		const current = stack.pop();
		if (!current) continue;

		if (current instanceof TFile && current.extension === "md") {
			files.push(current);
		} else if (current instanceof TFolder) {
			stack.push(...current.children);
		}
	}

	return files;
}

export async function loadDashboardStats(
	app: App,
	settings: FitnessAnalyticsSettings,
	exerciseLibrary: ExerciseLibraryService
): Promise<DashboardStats> {
	const folder = app.vault.getAbstractFileByPath(settings.workoutsFolder);
	const files: TFile[] = folder instanceof TFolder ? collectMarkdownFiles(folder) : [];

	const parseResults = await Promise.all(files.map((file) => parseWorkoutFile(app, file)));
	const workouts = parseResults
		.map((result) => result.workout)
		.filter((value): value is WorkoutEntry => value !== null);
	const warnings = parseResults
		.map((result) => result.warning)
		.filter((value): value is ParseWarning => value !== null);

	const today = startOfDay(new Date());
	const currentStart = new Date(today);
	currentStart.setDate(today.getDate() - settings.periodDays + 1);
	const currentEnd = new Date(today);
	currentEnd.setDate(today.getDate() + 1);

	const previousEnd = new Date(currentStart);
	const previousStart = new Date(currentStart);
	previousStart.setDate(currentStart.getDate() - settings.periodDays);

	const unknownMap = new Map<string, number>();
	return {
		periodDays: settings.periodDays,
		current: aggregatePeriod(workouts, currentStart, currentEnd, exerciseLibrary, unknownMap),
		previous: aggregatePeriod(workouts, previousStart, previousEnd, exerciseLibrary, unknownMap),
		unknownExercises: [...unknownMap.entries()]
			.map(([name, occurrences]) => ({ name, occurrences }))
			.sort((a, b) => b.occurrences - a.occurrences),
		warnings,
	};
}
