import { App, TAbstractFile, TFile, TFolder, parseYaml } from "obsidian";
import type { ExerciseLibraryService } from "./exerciseLibrary";
import { SPECIFIC_TO_BROAD } from "./exerciseLibrary";
import type { FitnessAnalyticsSettings } from "./settings";

export const BROAD_GROUP_KEYS = ["peito", "costas", "pernas", "ombros", "braços", "core"] as const;
export type BroadGroupKey = (typeof BROAD_GROUP_KEYS)[number];

export type PeriodPreset = "7_dias" | "30_dias" | "esta_semana" | "este_mes";
export type DashboardFocusMode = "grupos" | "especificos";

interface RawExerciseEntry {
	name?: unknown;
	nome?: unknown;
	sets?: unknown;
	series?: unknown;
	"séries"?: unknown;
	reps?: unknown;
	repeticoes?: unknown;
	"repetições"?: unknown;
	weight?: unknown;
	peso?: unknown;
	muscle?: unknown;
	musculo?: unknown;
	"músculo"?: unknown;
}

export interface ExerciseClassification {
	name: string;
	sets: number;
	reps: number;
	weight: number;
	broadGroup: BroadGroupKey | "não classificado";
	specificMuscle: string;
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
	periodStart: Date;
	periodEndInclusive: Date;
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

function normalizeText(value: string): string {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function coerceNumber(value: unknown): number {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string") {
		const parsed = Number(String(value).replace(",", "."));
		return Number.isFinite(parsed) ? parsed : 0;
	}
	return 0;
}

function startOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function parseFrontmatterDate(value: unknown): Date | null {
	if (value instanceof Date && !Number.isNaN(value.getTime())) return startOfDay(value);
	if (typeof value === "number") {
		const asDate = new Date(value);
		return Number.isNaN(asDate.getTime()) ? null : startOfDay(asDate);
	}
	if (typeof value !== "string") return null;

	const raw = value.trim();
	const ymd = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (ymd) {
		const date = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
		return Number.isNaN(date.getTime()) ? null : date;
	}

	const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
	if (dmy) {
		const date = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
		return Number.isNaN(date.getTime()) ? null : date;
	}

	const fallback = new Date(raw);
	return Number.isNaN(fallback.getTime()) ? null : startOfDay(fallback);
}

function normalizeBroadGroup(group: string | undefined): BroadGroupKey | null {
	if (!group) return null;
	const raw = normalizeText(group);
	const map: Record<string, BroadGroupKey> = {
		peito: "peito",
		peitoral: "peito",
		costas: "costas",
		pernas: "pernas",
		ombros: "ombros",
		bracos: "braços",
		core: "core",
	};
	return map[raw] ?? null;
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
		const startsListItem = /^\s*[-]/.test(line);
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

function extractExercisesFromContent(content: string): RawExerciseEntry[] {
	const yamlBlock = extractExercisesYamlBlock(content);
	if (!yamlBlock) return [];
	const parsed = parseYaml(yamlBlock) as { exercises?: RawExerciseEntry[] } | null;
	if (parsed?.exercises && Array.isArray(parsed.exercises)) return parsed.exercises;
	return [];
}

function normalizeExercise(raw: RawExerciseEntry): { name: string; sets: number; reps: number; weight: number; muscle?: string } {
	const name = String(raw.nome ?? raw.name ?? "Exercício Sem Nome").trim() || "Exercício Sem Nome";
	const sets = coerceNumber(raw["séries"] ?? raw.series ?? raw.sets);
	const reps = coerceNumber(raw["repetições"] ?? raw.repeticoes ?? raw.reps);
	const weight = coerceNumber(raw.peso ?? raw.weight);
	const muscle = String(raw["músculo"] ?? raw.musculo ?? raw.muscle ?? "").trim() || undefined;
	return { name, sets, reps, weight, muscle };
}

function classifyExercise(raw: RawExerciseEntry, exerciseLibrary: ExerciseLibraryService): ExerciseClassification {
	const normalized = normalizeExercise(raw);
	const found = exerciseLibrary.findMatch(normalized.name);
	const broad =
		normalizeBroadGroup(found?.broadGroup) ??
		normalizeBroadGroup(normalized.muscle) ??
		normalizeBroadGroup(SPECIFIC_TO_BROAD[normalized.muscle ?? ""]);
	const specific = found?.primaryMuscle?.trim() || normalized.muscle || "não classificado";
	return {
		name: normalized.name,
		sets: normalized.sets,
		reps: normalized.reps,
		weight: normalized.weight,
		broadGroup: broad ?? "não classificado",
		specificMuscle: specific,
	};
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

async function parseWorkoutFile(
	app: App,
	file: TFile,
	exerciseLibrary: ExerciseLibraryService
): Promise<{ workout: WorkoutEntry | null; warning: ParseWarning | null; unknownNames: string[] }> {
	const content = await app.vault.cachedRead(file);
	const cache = app.metadataCache.getFileCache(file);
	const date = parseFrontmatterDate(cache?.frontmatter?.date);
	if (!date) {
		return {
			workout: null,
			warning: cache?.frontmatter?.date ? { filePath: file.path, message: "Data Inválida No Frontmatter." } : null,
			unknownNames: [],
		};
	}

	const durationMin = coerceNumber(cache?.frontmatter?.duration_min);
	try {
		const exercisesRaw = extractExercisesFromContent(content);
		const exercises = exercisesRaw.map((exercise) => classifyExercise(exercise, exerciseLibrary));
		const unknownNames = exercises.filter((entry) => entry.broadGroup === "não classificado").map((entry) => entry.name);
		return { workout: { filePath: file.path, date, durationMin, exercises }, warning: null, unknownNames };
	} catch {
		return {
			workout: { filePath: file.path, date, durationMin, exercises: [] },
			warning: {
				filePath: file.path,
				message: "Não Foi Possível Interpretar O Bloco YAML 'exercises'. Verifique Indentação E Campos.",
			},
			unknownNames: [],
		};
	}
}

function getDateRange(preset: PeriodPreset): DateRange {
	const today = startOfDay(new Date());
	const endExclusive = new Date(today);
	endExclusive.setDate(endExclusive.getDate() + 1);

	if (preset === "esta_semana") {
		const start = new Date(today);
		const weekday = start.getDay() || 7;
		start.setDate(start.getDate() - weekday + 1);
		const durationDays = Math.max(1, Math.round((endExclusive.getTime() - start.getTime()) / 86400000));
		return { start, endExclusive, durationDays, label: "Esta Semana" };
	}

	if (preset === "este_mes") {
		const start = new Date(today.getFullYear(), today.getMonth(), 1);
		const durationDays = Math.max(1, Math.round((endExclusive.getTime() - start.getTime()) / 86400000));
		return { start, endExclusive, durationDays, label: "Este Mês" };
	}

	const days = preset === "30_dias" ? 30 : 7;
	const start = new Date(today);
	start.setDate(today.getDate() - days + 1);
	return { start, endExclusive, durationDays: days, label: days === 30 ? "Últimos 30 Dias" : "Últimos 7 Dias" };
}

function addExerciseToBucket(bucket: MuscleBucket, exercise: ExerciseClassification): void {
	bucket.sets += exercise.sets;
	bucket.repetitions += exercise.sets * exercise.reps;
	if (!bucket.exercises.includes(exercise.name)) bucket.exercises.push(exercise.name);
}

function matchesFilter(exercise: ExerciseClassification, focusMode: DashboardFocusMode, filterKey: string | null): boolean {
	if (!filterKey) return true;
	if (focusMode === "grupos") return normalizeText(exercise.broadGroup) === normalizeText(filterKey);
	return normalizeText(exercise.specificMuscle) === normalizeText(filterKey);
}

function aggregatePeriod(
	workouts: WorkoutEntry[],
	rangeStart: Date,
	rangeEndExclusive: Date,
	focusMode: DashboardFocusMode,
	filterKey: string | null
): AggregatedStats {
	const stats = emptyStats();
	for (const workout of workouts) {
		if (workout.date < rangeStart || workout.date >= rangeEndExclusive) continue;
		const filtered = workout.exercises.filter((exercise) => matchesFilter(exercise, focusMode, filterKey));
		if (filtered.length === 0) continue;
		stats.workouts += 1;
		stats.totalDuration += workout.durationMin;
		for (const exercise of filtered) {
			stats.totalSets += exercise.sets;
			stats.totalRepetitions += exercise.sets * exercise.reps;
			stats.totalExercises += 1;
			if (exercise.broadGroup !== "não classificado") addExerciseToBucket(stats.muscleGroups[exercise.broadGroup], exercise);
			const specific = exercise.specificMuscle || "não classificado";
			if (!stats.specificMuscles[specific]) stats.specificMuscles[specific] = createMuscleBucket();
			addExerciseToBucket(stats.specificMuscles[specific], exercise);
		}
	}
	return stats;
}

function buildWeeklyEvolution(workouts: WorkoutEntry[], range: DateRange, focusMode: DashboardFocusMode, filterKey: string | null): TimelinePoint[] {
	const points = new Map<string, TimelinePoint>();
	const cursor = new Date(range.start);
	while (cursor < range.endExclusive) {
		const weekStart = new Date(cursor);
		const day = weekStart.getDay() || 7;
		weekStart.setDate(weekStart.getDate() - day + 1);
		const key = weekStart.toISOString().slice(0, 10);
		if (!points.has(key)) points.set(key, { label: key.slice(5), workouts: 0, sets: 0, repetitions: 0 });
		cursor.setDate(cursor.getDate() + 1);
	}

	for (const workout of workouts) {
		if (workout.date < range.start || workout.date >= range.endExclusive) continue;
		const filtered = workout.exercises.filter((exercise) => matchesFilter(exercise, focusMode, filterKey));
		if (filtered.length === 0) continue;
		const weekStart = new Date(workout.date);
		const day = weekStart.getDay() || 7;
		weekStart.setDate(weekStart.getDate() - day + 1);
		const key = weekStart.toISOString().slice(0, 10);
		const point = points.get(key);
		if (!point) continue;
		point.workouts += 1;
		for (const exercise of filtered) {
			point.sets += exercise.sets;
			point.repetitions += exercise.sets * exercise.reps;
		}
	}
	return [...points.values()].sort((a, b) => a.label.localeCompare(b.label));
}

function buildHeatmap(workouts: WorkoutEntry[], range: DateRange, focusMode: DashboardFocusMode, filterKey: string | null): HeatmapCell[] {
	const map = new Map<string, HeatmapCell>();
	for (const workout of workouts) {
		if (workout.date < range.start || workout.date >= range.endExclusive) continue;
		if (!workout.exercises.some((exercise) => matchesFilter(exercise, focusMode, filterKey))) continue;
		const weekStart = new Date(workout.date);
		const day = weekStart.getDay() || 7;
		weekStart.setDate(weekStart.getDate() - day + 1);
		const weekLabel = weekStart.toISOString().slice(5, 10);
		const key = `${weekLabel}-${day}`;
		if (!map.has(key)) map.set(key, { weekLabel, weekday: day, workouts: 0 });
		map.get(key)!.workouts += 1;
	}
	return [...map.values()];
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
	const range = getDateRange(preset);

	const folder = app.vault.getAbstractFileByPath(settings.workoutsFolder);
	const files = folder instanceof TFolder ? collectMarkdownFiles(folder) : [];
	const parsed = await Promise.all(files.map((file) => parseWorkoutFile(app, file, exerciseLibrary)));
	const workouts = parsed.map((item) => item.workout).filter((value): value is WorkoutEntry => value !== null);
	const warnings = parsed.map((item) => item.warning).filter((value): value is ParseWarning => value !== null);
	const unknownMap = new Map<string, number>();
	for (const item of parsed) {
		for (const name of item.unknownNames) unknownMap.set(name, (unknownMap.get(name) ?? 0) + 1);
	}

	const previousEnd = new Date(range.start);
	const previousStart = new Date(range.start);
	previousStart.setDate(previousStart.getDate() - range.durationDays);

	const periodEndInclusive = new Date(range.endExclusive);
	periodEndInclusive.setDate(periodEndInclusive.getDate() - 1);

	return {
		periodLabel: range.label,
		periodStart: range.start,
		periodEndInclusive,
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
