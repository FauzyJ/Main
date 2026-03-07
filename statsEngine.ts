import { App, TAbstractFile, TFile, TFolder, parseYaml } from "obsidian";
import type { ExerciseLibraryService } from "./exerciseLibrary";
import { SPECIFIC_TO_BROAD } from "./exerciseLibrary";
import type { FitnessAnalyticsSettings } from "./settings";

export const BROAD_GROUP_KEYS = ["peito", "costas", "pernas", "ombros", "braços", "core"] as const;
export type BroadGroupKey = (typeof BROAD_GROUP_KEYS)[number];

export type PeriodPreset = "7_dias" | "30_dias" | "esta_semana" | "este_mes";
export type DashboardFocusMode = "grupos" | "especificos";

export interface ExerciseEntry {
	name?: string;
	muscle?: string;
	sets?: number;
	reps?: number;
	weight?: number;
}

export interface ParseWarning {
	filePath: string;
	message: string;
}

export interface TimelinePoint {
	label: string;
	workouts: number;
	sets: number;
	repetitions: number;
}

export interface HeatmapCell {
	weekLabel: string;
	weekday: number;
	workouts: number;
}

export interface ExerciseClassification {
	name: string;
	sets: number;
	reps: number;
	broadGroup: BroadGroupKey | "não classificado";
	specificMuscle: string;
}

export interface WorkoutEntry {
	filePath: string;
	date: Date;
	durationMin: number;
	exercises: ExerciseClassification[];
}

export interface UnknownExerciseSummary {
	name: string;
	occurrences: number;
}

export interface MuscleBucket {
	sets: number;
	repetitions: number;
	exercises: string[];
}

export interface AggregatedStats {
	workouts: number;
	totalDuration: number;
	totalSets: number;
	totalRepetitions: number;
	totalExercises: number;
	muscleGroups: Record<BroadGroupKey, MuscleBucket>;
	specificMuscles: Record<string, MuscleBucket>;
}

export interface DashboardStats {
	periodLabel: string;
	preset: PeriodPreset;
	current: AggregatedStats;
	previous: AggregatedStats;
	unknownExercises: UnknownExerciseSummary[];
	warnings: ParseWarning[];
	weeklyEvolution: TimelinePoint[];
	heatmap: HeatmapCell[];
	filterKey: string | null;
	focusMode: DashboardFocusMode;
}

export interface StatsQuery {
	preset?: PeriodPreset;
	focusMode?: DashboardFocusMode;
	filterKey?: string | null;
}

interface DateRange {
	start: Date;
	endExclusive: Date;
	label: string;
	durationDays: number;
}

function createMuscleBucket(): MuscleBucket {
	return { sets: 0, repetitions: 0, exercises: [] };
}

function createEmptyMuscleGroups(): Record<BroadGroupKey, MuscleBucket> {
	return {
		peito: createMuscleBucket(),
		costas: createMuscleBucket(),
		pernas: createMuscleBucket(),
		ombros: createMuscleBucket(),
		braços: createMuscleBucket(),
		core: createMuscleBucket(),
	};
}

function emptyStats(): AggregatedStats {
	return {
		workouts: 0,
		totalDuration: 0,
		totalSets: 0,
		totalRepetitions: 0,
		totalExercises: 0,
		muscleGroups: createEmptyMuscleGroups(),
		specificMuscles: {},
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

		if (startsTopLevel) break;
		blockLines.push(line);
	}

	return blockLines.join("\n");
}

function extractExercisesFromContent(content: string): ExerciseEntry[] {
	const yamlBlock = extractExercisesYamlBlock(content);
	if (!yamlBlock) return [];
	const parsed = parseYaml(yamlBlock) as { exercises?: ExerciseEntry[] } | null;
	if (parsed?.exercises && Array.isArray(parsed.exercises)) return parsed.exercises;
	return [];
}

function classifyExercise(raw: ExerciseEntry, exerciseLibrary: ExerciseLibraryService): ExerciseClassification {
	const name = raw.name?.trim() || "Exercício Sem Nome";
	const sets = coerceNumber(raw.sets);
	const reps = coerceNumber(raw.reps);
	const found = exerciseLibrary.findMatch(name);
	const broad = normalizeBroadGroup(found?.broadGroup) ?? normalizeBroadGroup(raw.muscle) ?? normalizeBroadGroup(SPECIFIC_TO_BROAD[raw.muscle ?? ""]);
	const specific = found?.primaryMuscle?.trim() || raw.muscle?.trim() || "não classificado";

	return {
		name,
		sets,
		reps,
		broadGroup: broad ?? "não classificado",
		specificMuscle: specific,
	};
}

async function parseWorkoutFile(
	app: App,
	file: TFile,
	exerciseLibrary: ExerciseLibraryService
): Promise<{ workout: WorkoutEntry | null; warning: ParseWarning | null; unknownNames: string[] }> {
	const content = await app.vault.cachedRead(file);
	const cache = app.metadataCache.getFileCache(file);
	const dateValue = cache?.frontmatter?.date;
	if (!dateValue) return { workout: null, warning: null, unknownNames: [] };

	const date = new Date(String(dateValue));
	if (Number.isNaN(date.getTime())) {
		return {
			workout: null,
			warning: { filePath: file.path, message: "Data Inválida No Frontmatter." },
			unknownNames: [],
		};
	}

	const durationMin = coerceNumber(cache?.frontmatter?.duration_min);
	try {
		const exercisesRaw = extractExercisesFromContent(content);
		const exercises = exercisesRaw.map((exercise) => classifyExercise(exercise, exerciseLibrary));
		const unknownNames = exercises.filter((entry) => entry.broadGroup === "não classificado").map((entry) => entry.name);
		return {
			workout: { filePath: file.path, date, durationMin, exercises },
			warning: null,
			unknownNames,
		};
	} catch {
		return {
			workout: { filePath: file.path, date, durationMin, exercises: [] },
			warning: {
				filePath: file.path,
				message: "Não Foi Possível Ler O Bloco YAML De Exercícios. Verifique A Indentação Do Bloco Exercises.",
			},
			unknownNames: [],
		};
	}
}

function startOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function endOfDayExclusive(date: Date): Date {
	const end = startOfDay(date);
	end.setDate(end.getDate() + 1);
	return end;
}

function getDateRange(preset: PeriodPreset, fallbackDays: 7 | 30): DateRange {
	const today = startOfDay(new Date());
	if (preset === "esta_semana") {
		const start = new Date(today);
		const day = start.getDay() || 7;
		start.setDate(start.getDate() - day + 1);
		return {
			start,
			endExclusive: endOfDayExclusive(today),
			label: "Esta Semana",
			durationDays: Math.max(1, Math.floor((endOfDayExclusive(today).getTime() - start.getTime()) / 86400000)),
		};
	}
	if (preset === "este_mes") {
		const start = new Date(today.getFullYear(), today.getMonth(), 1);
		return {
			start,
			endExclusive: endOfDayExclusive(today),
			label: "Este Mês",
			durationDays: Math.max(1, Math.floor((endOfDayExclusive(today).getTime() - start.getTime()) / 86400000)),
		};
	}

	const days = preset === "30_dias" ? 30 : preset === "7_dias" ? 7 : fallbackDays;
	const start = new Date(today);
	start.setDate(today.getDate() - days + 1);
	return {
		start,
		endExclusive: endOfDayExclusive(today),
		label: days === 30 ? "Últimos 30 Dias" : "Últimos 7 Dias",
		durationDays: days,
	};
}

function addExerciseToBucket(bucket: MuscleBucket, exercise: ExerciseClassification): void {
	bucket.sets += exercise.sets;
	bucket.repetitions += exercise.sets * exercise.reps;
	if (!bucket.exercises.includes(exercise.name)) bucket.exercises.push(exercise.name);
}

function matchesFilter(exercise: ExerciseClassification, focusMode: DashboardFocusMode, filterKey: string | null): boolean {
	if (!filterKey) return true;
	if (focusMode === "grupos") return exercise.broadGroup === filterKey;
	return normalizeText(exercise.specificMuscle) === normalizeText(filterKey);
}

function aggregatePeriod(
	workouts: WorkoutEntry[],
	rangeStart: Date,
	rangeEnd: Date,
	focusMode: DashboardFocusMode,
	filterKey: string | null
): AggregatedStats {
	const stats = emptyStats();

	for (const workout of workouts) {
		if (workout.date < rangeStart || workout.date >= rangeEnd) continue;
		const filteredExercises = workout.exercises.filter((exercise) => matchesFilter(exercise, focusMode, filterKey));
		if (filteredExercises.length === 0) continue;

		stats.workouts += 1;
		stats.totalDuration += workout.durationMin;
		for (const exercise of filteredExercises) {
			stats.totalSets += exercise.sets;
			stats.totalRepetitions += exercise.sets * exercise.reps;
			stats.totalExercises += 1;

			if (exercise.broadGroup !== "não classificado") {
				addExerciseToBucket(stats.muscleGroups[exercise.broadGroup], exercise);
			}

			const specificKey = exercise.specificMuscle || "não classificado";
			if (!stats.specificMuscles[specificKey]) stats.specificMuscles[specificKey] = createMuscleBucket();
			addExerciseToBucket(stats.specificMuscles[specificKey], exercise);
		}
	}

	return stats;
}

function buildWeeklyEvolution(workouts: WorkoutEntry[], range: DateRange, focusMode: DashboardFocusMode, filterKey: string | null): TimelinePoint[] {
	const points = new Map<string, TimelinePoint>();
	const current = new Date(range.start);
	while (current < range.endExclusive) {
		const weekStart = new Date(current);
		const day = weekStart.getDay() || 7;
		weekStart.setDate(weekStart.getDate() - day + 1);
		const key = weekStart.toISOString().slice(0, 10);
		if (!points.has(key)) {
			points.set(key, { label: key.slice(5), workouts: 0, sets: 0, repetitions: 0 });
		}
		current.setDate(current.getDate() + 1);
	}

	for (const workout of workouts) {
		if (workout.date < range.start || workout.date >= range.endExclusive) continue;
		const day = workout.date.getDay() || 7;
		const weekStart = startOfDay(workout.date);
		weekStart.setDate(weekStart.getDate() - day + 1);
		const key = weekStart.toISOString().slice(0, 10);
		const point = points.get(key);
		if (!point) continue;
		const filtered = workout.exercises.filter((exercise) => matchesFilter(exercise, focusMode, filterKey));
		if (filtered.length === 0) continue;
		point.workouts += 1;
		for (const exercise of filtered) {
			point.sets += exercise.sets;
			point.repetitions += exercise.sets * exercise.reps;
		}
	}

	return [...points.values()].sort((a, b) => a.label.localeCompare(b.label));
}

function buildHeatmap(workouts: WorkoutEntry[], range: DateRange, focusMode: DashboardFocusMode, filterKey: string | null): HeatmapCell[] {
	const heatmapMap = new Map<string, HeatmapCell>();
	for (const workout of workouts) {
		if (workout.date < range.start || workout.date >= range.endExclusive) continue;
		const filtered = workout.exercises.filter((exercise) => matchesFilter(exercise, focusMode, filterKey));
		if (filtered.length === 0) continue;
		const day = workout.date.getDay() || 7;
		const weekStart = startOfDay(workout.date);
		weekStart.setDate(weekStart.getDate() - day + 1);
		const weekLabel = weekStart.toISOString().slice(5, 10);
		const key = `${weekLabel}-${day}`;
		if (!heatmapMap.has(key)) {
			heatmapMap.set(key, { weekLabel, weekday: day, workouts: 0 });
		}
		heatmapMap.get(key)!.workouts += 1;
	}
	return [...heatmapMap.values()];
}

function collectMarkdownFiles(root: TFolder): TFile[] {
	const files: TFile[] = [];
	const stack: TAbstractFile[] = [...root.children];
	while (stack.length > 0) {
		const current = stack.pop();
		if (!current) continue;
		if (current instanceof TFile && current.extension === "md") files.push(current);
		else if (current instanceof TFolder) stack.push(...current.children);
	}
	return files;
}

export async function loadDashboardStats(
	app: App,
	settings: FitnessAnalyticsSettings,
	exerciseLibrary: ExerciseLibraryService,
	query: StatsQuery = {}
): Promise<DashboardStats> {
	const preset = query.preset ?? (settings.periodDays === 30 ? "30_dias" : "7_dias");
	const focusMode = query.focusMode ?? "grupos";
	const filterKey = query.filterKey ?? null;
	const range = getDateRange(preset, settings.periodDays);

	const folder = app.vault.getAbstractFileByPath(settings.workoutsFolder);
	const files: TFile[] = folder instanceof TFolder ? collectMarkdownFiles(folder) : [];

	const parseResults = await Promise.all(files.map((file) => parseWorkoutFile(app, file, exerciseLibrary)));
	const workouts = parseResults.map((result) => result.workout).filter((value): value is WorkoutEntry => value !== null);
	const warnings = parseResults.map((result) => result.warning).filter((value): value is ParseWarning => value !== null);
	const unknownMap = new Map<string, number>();
	for (const result of parseResults) {
		for (const name of result.unknownNames) unknownMap.set(name, (unknownMap.get(name) ?? 0) + 1);
	}

	const previousEnd = new Date(range.start);
	const previousStart = new Date(range.start);
	previousStart.setDate(previousStart.getDate() - range.durationDays);

	return {
		periodLabel: range.label,
		preset,
		focusMode,
		filterKey,
		current: aggregatePeriod(workouts, range.start, range.endExclusive, focusMode, filterKey),
		previous: aggregatePeriod(workouts, previousStart, previousEnd, focusMode, filterKey),
		unknownExercises: [...unknownMap.entries()]
			.map(([name, occurrences]) => ({ name, occurrences }))
			.sort((a, b) => b.occurrences - a.occurrences),
		warnings,
		weeklyEvolution: buildWeeklyEvolution(workouts, range, focusMode, filterKey),
		heatmap: buildHeatmap(workouts, range, focusMode, filterKey),
	};
}
