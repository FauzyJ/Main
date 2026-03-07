import { ItemView, Notice, Setting, WorkspaceLeaf } from "obsidian";
import {
	ArcElement,
	BarController,
	BarElement,
	CategoryScale,
	Chart,
	DoughnutController,
	Filler,
	Legend,
	LineController,
	LineElement,
	LinearScale,
	PointElement,
	RadarController,
	RadialLinearScale,
	Tooltip,
} from "chart.js";
import type FitnessAnalyticsPlugin from "./main";
import { BROAD_GROUPS, SPECIFIC_MUSCLES } from "./exerciseLibrary";
import { BROAD_GROUP_KEYS, DashboardFocusMode, HeatmapCell, PeriodPreset, loadDashboardStats } from "./statsEngine";

Chart.register(
	ArcElement,
	BarController,
	BarElement,
	CategoryScale,
	DoughnutController,
	LineController,
	LineElement,
	LinearScale,
	PointElement,
	RadarController,
	RadialLinearScale,
	Filler,
	Tooltip,
	Legend
);

export const DASHBOARD_VIEW_TYPE = "fitness-analytics-dashboard-view";

interface MetricCardData {
	label: string;
	current: number;
	previous: number;
	format?: (value: number) => string;
	accent: string;
	subtitle: string;
}

interface RegionDef {
	key: string;
	label: string;
	paths: string[];
}

const FRONT_REGIONS: RegionDef[] = [
	{ key: "peito", label: "Peitoral", paths: ["M88 110 C96 94,124 94,132 110 L127 156 C118 165,102 165,93 156 Z"] },
	{ key: "ombros", label: "Ombros", paths: ["M67 102 C74 85,92 82,105 92 L93 120 C82 123,72 117,67 102", "M153 102 C146 85,128 82,115 92 L127 120 C138 123,148 117,153 102"] },
	{ key: "bracos", label: "Bíceps", paths: ["M65 125 C55 140,56 172,67 192 C74 197,81 194,84 184 L81 136 C77 126,71 122,65 125", "M155 125 C165 140,164 172,153 192 C146 197,139 194,136 184 L139 136 C143 126,149 122,155 125"] },
	{ key: "bracos", label: "Antebraços", paths: ["M67 192 C60 206,60 228,70 246 C77 248,83 244,85 236 L83 192 Z", "M153 192 C160 206,160 228,150 246 C143 248,137 244,135 236 L137 192 Z"] },
	{ key: "core", label: "Abdômen", paths: ["M95 160 C102 150,118 150,125 160 L123 224 C115 236,105 236,97 224 Z"] },
	{ key: "pernas", label: "Quadríceps", paths: ["M97 232 C92 258,90 297,95 336 C101 341,108 340,111 332 L111 232 Z", "M123 232 C128 258,130 297,125 336 C119 341,112 340,109 332 L109 232 Z"] },
	{ key: "pernas", label: "Adutores", paths: ["M108 232 L110 302 L103 302 L100 235 Z", "M112 232 L110 302 L117 302 L120 235 Z"] },
	{ key: "pernas", label: "Abdutores", paths: ["M94 236 L101 318 L92 324 L86 248 Z", "M126 236 L119 318 L128 324 L134 248 Z"] },
	{ key: "pernas", label: "Panturrilhas", paths: ["M95 336 C90 356,92 380,102 397 C109 398,113 394,114 386 L110 336 Z", "M125 336 C130 356,128 380,118 397 C111 398,107 394,106 386 L110 336 Z"] },
];

const BACK_REGIONS: RegionDef[] = [
	{ key: "costas", label: "Trapézio", paths: ["M88 108 C96 93,124 93,132 108 L124 136 C116 141,104 141,96 136 Z"] },
	{ key: "costas", label: "Dorsal", paths: ["M87 136 C95 126,125 126,133 136 L128 206 C118 218,102 218,92 206 Z"] },
	{ key: "core", label: "Lombar", paths: ["M96 206 C103 198,117 198,124 206 L122 242 C115 248,105 248,98 242 Z"] },
	{ key: "bracos", label: "Tríceps", paths: ["M64 124 C54 140,55 174,66 194 C73 199,80 196,83 186 L80 136 C76 126,70 122,64 124", "M156 124 C166 140,165 174,154 194 C147 199,140 196,137 186 L140 136 C144 126,150 122,156 124"] },
	{ key: "bracos", label: "Antebraços", paths: ["M66 194 C59 208,59 230,69 247 C76 249,82 245,84 237 L82 194 Z", "M154 194 C161 208,161 230,151 247 C144 249,138 245,136 237 L138 194 Z"] },
	{ key: "pernas", label: "Glúteos", paths: ["M95 240 C100 228,120 228,125 240 L123 268 C115 277,105 277,97 268 Z"] },
	{ key: "pernas", label: "Posterior De Coxa", paths: ["M97 268 C91 292,90 320,95 344 C101 348,108 347,111 338 L111 268 Z", "M123 268 C129 292,130 320,125 344 C119 348,112 347,109 338 L109 268 Z"] },
	{ key: "pernas", label: "Panturrilhas", paths: ["M95 344 C90 364,92 386,102 400 C109 401,113 397,114 389 L110 344 Z", "M125 344 C130 364,128 386,118 400 C111 401,107 397,106 389 L110 344 Z"] },
];

function toPtBrLabel(value: string): string {
	return value
		.split(" ")
		.map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
		.join(" ");
}

function formatDatePt(date: Date): string {
	const dd = String(date.getDate()).padStart(2, "0");
	const mm = String(date.getMonth() + 1).padStart(2, "0");
	const yyyy = date.getFullYear();
	return `${dd}/${mm}/${yyyy}`;
}

export class DashboardView extends ItemView {
	plugin: FitnessAnalyticsPlugin;
	charts: Chart[] = [];
	preset: PeriodPreset;
	focusMode: DashboardFocusMode = "grupos";
	selectedKey: string | null = null;
	bodyFace: "frente" | "costas" = "frente";

	constructor(leaf: WorkspaceLeaf, plugin: FitnessAnalyticsPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.preset = plugin.settings.periodDays === 30 ? "30_dias" : "7_dias";
	}

	getViewType(): string {
		return DASHBOARD_VIEW_TYPE;
	}
	getDisplayText(): string {
		return "Dashboard Fitness";
	}
	getIcon(): string {
		return "activity";
	}

	async onOpen(): Promise<void> {
		await this.renderDashboard();
	}
	async onClose(): Promise<void> {
		this.destroyCharts();
	}
	async refresh(): Promise<void> {
		await this.renderDashboard();
	}

	private destroyCharts(): void {
		for (const chart of this.charts) chart.destroy();
		this.charts = [];
	}

	private percentDelta(current: number, previous: number): number {
		if (previous === 0 && current === 0) return 0;
		if (previous === 0) return 100;
		return ((current - previous) / previous) * 100;
	}

	private buildComparisonText(current: number, previous: number, formatter: (value: number) => string): string {
		const deltaAbsolute = current - previous;
		const deltaPercent = this.percentDelta(current, previous);
		const sign = deltaAbsolute > 0 ? "+" : "";
		return `${sign}${formatter(deltaAbsolute)} (${sign}${deltaPercent.toFixed(1)}%) Vs Período Anterior`;
	}

	private createMetricCard(parent: HTMLElement, data: MetricCardData): void {
		const card = parent.createDiv({ cls: "fitness-stat-card" });
		card.style.setProperty("--fitness-accent", data.accent);
		const formatter = data.format ?? ((value) => Math.round(value).toString());
		card.createDiv({ cls: "fitness-stat-label", text: data.label });
		card.createDiv({ cls: "fitness-stat-value", text: formatter(data.current) });
		card.createDiv({ cls: "fitness-stat-subtitle", text: data.subtitle });
		const trend = card.createDiv({ cls: "fitness-stat-delta" });
		trend.setText(this.buildComparisonText(data.current, data.previous, formatter));
		trend.toggleClass("is-positive", data.current >= data.previous);
		trend.toggleClass("is-negative", data.current < data.previous);
	}

	private computeRadarMax(values: number[]): number {
		const highest = Math.max(...values, 0);
		if (highest <= 0) return 10;
		const raw = highest * 1.25;
		const power = Math.pow(10, Math.floor(Math.log10(raw)));
		return Math.ceil(raw / power) * power;
	}

	private createFilterButtons(container: HTMLElement): void {
		const control = container.createDiv({ cls: "fitness-filter-controls" });
		const presets: Array<{ key: PeriodPreset; label: string }> = [
			{ key: "7_dias", label: "Últimos 7 Dias" },
			{ key: "30_dias", label: "Últimos 30 Dias" },
			{ key: "esta_semana", label: "Esta Semana" },
			{ key: "este_mes", label: "Este Mês" },
		];
		for (const preset of presets) {
			const button = control.createEl("button", { text: preset.label, cls: "fitness-filter-chip" });
			if (this.preset === preset.key) button.addClass("is-active");
			button.onclick = async () => {
				this.preset = preset.key;
				await this.renderDashboard();
			};
		}

		const modeSelect = control.createEl("select", { cls: "fitness-filter-select" });
		modeSelect.add(new Option("Grupos Musculares", "grupos"));
		modeSelect.add(new Option("Músculos Específicos", "especificos"));
		modeSelect.value = this.focusMode;
		modeSelect.onchange = async () => {
			this.focusMode = modeSelect.value as DashboardFocusMode;
			this.selectedKey = null;
			await this.renderDashboard();
		};

		if (this.selectedKey) {
			const clearButton = control.createEl("button", { text: `Limpar Filtro: ${toPtBrLabel(this.selectedKey)}`, cls: "fitness-filter-chip is-active" });
			clearButton.onclick = async () => {
				this.selectedKey = null;
				await this.renderDashboard();
			};
		}
	}

	private renderBodyMap(parent: HTMLElement, muscleGroups: Record<string, { sets: number; repetitions: number; exercises: string[] }>): void {
		const section = parent.createDiv({ cls: "fitness-section" });
		section.createEl("h3", { text: "Distribuição Corporal" });
		const top = section.createDiv({ cls: "fitness-body-top" });
		const toggle = top.createEl("button", { text: this.bodyFace === "frente" ? "Ver Costas" : "Ver Frente", cls: "fitness-filter-chip" });
		toggle.onclick = async () => {
			this.bodyFace = this.bodyFace === "frente" ? "costas" : "frente";
			await this.renderDashboard();
		};

		const mapWrap = section.createDiv({ cls: "fitness-body-map" });
		const svg = mapWrap.createSvg("svg", { attr: { viewBox: "0 0 220 420", cls: "fitness-body-svg" } });
		svg.createSvg("path", {
			attr: {
				d: "M110 22 C138 22,153 46,153 67 C153 83,145 98,132 104 C136 121,137 143,133 168 C140 188,142 219,136 250 C141 285,139 332,127 392 C122 410,98 410,93 392 C81 332,79 285,84 250 C78 219,80 188,87 168 C83 143,84 121,88 104 C75 98,67 83,67 67 C67 46,82 22,110 22 Z",
				fill: "var(--background-modifier-border)",
				opacity: "0.22",
			},
		});

		const regions = this.bodyFace === "frente" ? FRONT_REGIONS : BACK_REGIONS;
		const maxSets = Math.max(1, ...BROAD_GROUP_KEYS.map((key) => muscleGroups[key]?.sets ?? 0));
		const tooltip = section.createDiv({ cls: "fitness-map-tooltip", text: "Passe O Mouse Em Um Músculo Para Ver Detalhes." });

		for (const region of regions) {
			for (const path of region.paths) {
				const groupKey = region.key === "bracos" ? "braços" : region.key;
				const bucket = muscleGroups[groupKey] ?? { sets: 0, repetitions: 0, exercises: [] };
				const ratio = bucket.sets / maxSets;
				const element = svg.createSvg("path", { attr: { d: path, cls: "fitness-muscle-region" } });
				element.style.fill = `rgba(123, 205, 220, ${0.18 + ratio * 0.72})`;
				element.style.stroke = "rgba(120, 142, 176, 0.55)";
				element.style.strokeWidth = "1.4";
				element.addEventListener("mouseenter", () => {
					const exercises = bucket.exercises.slice(0, 4).join(", ") || "Sem Exercícios";
					tooltip.setText(`${region.label}: ${bucket.sets} Séries | ${bucket.repetitions} Repetições | ${exercises}`);
				});
				element.addEventListener("mouseleave", () => tooltip.setText("Passe O Mouse Em Um Músculo Para Ver Detalhes."));
				element.addEventListener("click", async () => {
					this.focusMode = "grupos";
					this.selectedKey = groupKey;
					await this.renderDashboard();
				});
			}
		}
	}

	private renderMuscleDetail(parent: HTMLElement, selectedKey: string | null, stats: Awaited<ReturnType<typeof loadDashboardStats>>): void {
		if (!selectedKey) return;
		const section = parent.createDiv({ cls: "fitness-section" });
		section.createEl("h3", { text: `Detalhes De ${toPtBrLabel(selectedKey)}` });
		const source =
			stats.focusMode === "grupos"
				? stats.current.muscleGroups[selectedKey as keyof typeof stats.current.muscleGroups]
				: stats.current.specificMuscles[selectedKey];
		if (!source) {
			section.createDiv({ cls: "fitness-empty-state", text: "Sem Dados Para O Filtro Selecionado." });
			return;
		}
		const totalSets = Math.max(1, stats.current.totalSets);
		const share = ((source.sets / totalSets) * 100).toFixed(1);
		section.createEl("p", { text: `Séries: ${source.sets}` });
		section.createEl("p", { text: `Repetições: ${source.repetitions}` });
		section.createEl("p", { text: `Participação No Período: ${share}%` });
		section.createEl("p", { text: `Exercícios Relacionados: ${source.exercises.slice(0, 6).join(", ") || "Nenhum"}` });
	}

	private createChartCard(parent: HTMLElement, title: string): HTMLCanvasElement {
		const section = parent.createDiv({ cls: "fitness-section" });
		section.createEl("h3", { text: title });
		const wrapper = section.createDiv({ cls: "fitness-chart-wrapper" });
		return wrapper.createEl("canvas");
	}

	private renderHeatmap(parent: HTMLElement, heatmap: HeatmapCell[]): void {
		const section = parent.createDiv({ cls: "fitness-section" });
		section.createEl("h3", { text: "Frequência De Treinos" });
		if (heatmap.length === 0) {
			section.createDiv({ cls: "fitness-empty-state", text: "Sem Treinos Para Exibir No Heatmap." });
			return;
		}
		const weekOrder = [...new Set(heatmap.map((cell) => cell.weekLabel))].sort();
		const grid = section.createDiv({ cls: "fitness-heatmap-grid" });
		const max = Math.max(1, ...heatmap.map((cell) => cell.workouts));
		for (let weekday = 1; weekday <= 7; weekday += 1) {
			for (const week of weekOrder) {
				const cell = heatmap.find((item) => item.weekLabel === week && item.weekday === weekday);
				const value = cell?.workouts ?? 0;
				const box = grid.createDiv({ cls: "fitness-heatmap-cell" });
				box.style.background = `rgba(118, 197, 185, ${0.10 + (value / max) * 0.78})`;
				box.setAttr("aria-label", `${week} | Dia ${weekday}: ${value} Treinos`);
				box.setText(value ? String(value) : "");
			}
		}
	}

	private async renderUnknownExerciseSection(parent: HTMLElement, unknownExercises: Array<{ name: string; occurrences: number }>): Promise<void> {
		const section = parent.createDiv({ cls: "fitness-section fitness-unknown-section" });
		section.createEl("h3", { text: "Exercícios Não Classificados" });
		if (unknownExercises.length === 0) {
			section.createDiv({ cls: "fitness-empty-state", text: "Tudo Classificado! Nenhum Exercício Pendente." });
			return;
		}
		for (const unknown of unknownExercises) {
			const row = section.createDiv({ cls: "fitness-unknown-row" });
			row.createEl("div", { text: `${unknown.name} (${unknown.occurrences}x)`, cls: "fitness-unknown-title" });
			let selectedMuscle = "não classificado";
			let selectedGroup = "não classificado";
			let aliasesRaw = "";
			new Setting(row)
				.setName("Músculo Específico")
				.addDropdown((dropdown) => {
					for (const muscle of SPECIFIC_MUSCLES) dropdown.addOption(muscle, toPtBrLabel(muscle));
					dropdown.setValue(selectedMuscle).onChange((value) => (selectedMuscle = value));
				});
			new Setting(row)
				.setName("Grupo Muscular")
				.addDropdown((dropdown) => {
					for (const group of BROAD_GROUPS) dropdown.addOption(group, toPtBrLabel(group));
					dropdown.setValue(selectedGroup).onChange((value) => (selectedGroup = value));
				});
			new Setting(row)
				.setName("Nomes Alternativos")
				.setDesc("Separe Por Vírgula")
				.addText((text) => text.setPlaceholder("Nome Alternativo 1, Nome Alternativo 2").onChange((value) => (aliasesRaw = value)));
			new Setting(row).addButton((button) =>
				button.setButtonText("Salvar Mapeamento").setCta().onClick(async () => {
					await this.plugin.upsertExerciseLibraryEntry({
						name: unknown.name,
						aliases: aliasesRaw
							.split(",")
							.map((item) => item.trim())
							.filter(Boolean),
						primaryMuscle: selectedMuscle,
						secondaryMuscles: [],
						broadGroup: selectedGroup,
						equipment: "",
						category: "",
					});
					new Notice(`Exercício "${unknown.name}" Classificado Com Sucesso.`);
					await this.renderDashboard();
				})
			);
		}
	}

	private renderWarnings(parent: HTMLElement, warnings: Array<{ filePath: string; message: string }>): void {
		if (warnings.length === 0) return;
		const section = parent.createDiv({ cls: "fitness-section fitness-warning-section" });
		section.createEl("h3", { text: "Avisos De Leitura" });
		for (const warning of warnings.slice(0, 6)) {
			section.createEl("p", { text: `${warning.filePath}: ${warning.message}`, cls: "fitness-warning-item" });
		}
		new Notice("Algumas Notas Têm YAML Inválido Em 'exercises'. Corrija O Bloco Para Melhor Precisão.", 7000);
	}

	private bindChartFilter(label: string): void {
		this.selectedKey = label.toLowerCase();
		this.focusMode = "grupos";
		void this.renderDashboard();
	}

	private summarySentence(stats: Awaited<ReturnType<typeof loadDashboardStats>>): string {
		const pairs = BROAD_GROUP_KEYS.map((key) => ({ key, sets: stats.current.muscleGroups[key].sets }));
		pairs.sort((a, b) => b.sets - a.sets);
		const top = pairs[0];
		const low = pairs[pairs.length - 1];
		return `Maior Foco: ${toPtBrLabel(top.key)} • Grupo Menos Trabalhado: ${toPtBrLabel(low.key)} • Maior Consistência: ${stats.current.workouts} Treinos No Período`;
	}

	private async renderDashboard(): Promise<void> {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("fitness-dashboard-root");
		this.destroyCharts();

		const stats = await loadDashboardStats(this.app, this.plugin.settings, this.plugin.exerciseLibrary, {
			preset: this.preset,
			focusMode: this.focusMode,
			filterKey: this.selectedKey,
		});

		contentEl.createEl("h2", { text: "Dashboard Fitness Premium" });
		contentEl.createEl("p", { cls: "fitness-period-label", text: `${stats.periodLabel} • ${formatDatePt(stats.periodStart)} – ${formatDatePt(stats.periodEndInclusive)}` });
		contentEl.createEl("p", { cls: "fitness-summary-line", text: this.summarySentence(stats) });
		this.createFilterButtons(contentEl);

		if (stats.current.workouts === 0) {
			contentEl.createDiv({ cls: "fitness-empty-state fitness-empty-large", text: "Nenhum Treino Encontrado Para O Período Selecionado. Adicione Notas De Treino Na Pasta Configurada Para Ver Seus Indicadores." });
		}

		const cardsContainer = contentEl.createDiv({ cls: "fitness-stat-grid" });
		const metrics: MetricCardData[] = [
			{ label: "Treinos", current: stats.current.workouts, previous: stats.previous.workouts, accent: "#9ec5ff", subtitle: "Total De Sessões Registradas" },
			{ label: "Tempo Acumulado", current: stats.current.totalDuration, previous: stats.previous.totalDuration, format: (v) => `${Math.round(v)} Min`, accent: "#9dd9c2", subtitle: "Soma De duration_min" },
			{ label: "Repetições Acumuladas", current: stats.current.totalRepetitions, previous: stats.previous.totalRepetitions, accent: "#c7b7ff", subtitle: "Soma De Séries × Repetições" },
			{ label: "Séries", current: stats.current.totalSets, previous: stats.previous.totalSets, accent: "#b5d8ff", subtitle: "Total De Séries Registradas" },
			{ label: "Exercícios", current: stats.current.totalExercises, previous: stats.previous.totalExercises, accent: "#cce2ff", subtitle: "Entradas De Exercício No Período" },
		];
		for (const metric of metrics) this.createMetricCard(cardsContainer, metric);

		this.renderBodyMap(contentEl, stats.current.muscleGroups);
		this.renderMuscleDetail(contentEl, this.selectedKey, stats);

		const radarData = BROAD_GROUP_KEYS.map((key) => stats.current.muscleGroups[key].sets);
		const radarCanvas = this.createChartCard(contentEl, "Radar De Séries Por Grupo Muscular");
		const radarChart = new Chart(radarCanvas, {
			type: "radar",
			data: {
				labels: BROAD_GROUP_KEYS.map(toPtBrLabel),
				datasets: [
					{
						label: "Séries",
						data: radarData,
						backgroundColor: "rgba(128, 173, 255, 0.20)",
						borderColor: "rgba(128, 173, 255, 0.95)",
						borderWidth: 3,
						pointRadius: 4,
						pointHoverRadius: 6,
					},
				],
			},
			options: {
				animation: { duration: 650, easing: "easeOutQuart" },
				plugins: { tooltip: { callbacks: { label: (ctx) => `${ctx.formattedValue} Séries` } } },
				scales: { r: { beginAtZero: true, max: this.computeRadarMax(radarData), ticks: { precision: 0 } } },
				onClick: (_, elements) => {
					if (elements.length > 0) this.bindChartFilter(BROAD_GROUP_KEYS[elements[0].index]);
				},
			},
		});
		this.charts.push(radarChart);

		const barCanvas = this.createChartCard(contentEl, "Séries Por Grupo Muscular");
		const barChart = new Chart(barCanvas, {
			type: "bar",
			data: {
				labels: BROAD_GROUP_KEYS.map(toPtBrLabel),
				datasets: [{ label: "Séries", data: radarData, backgroundColor: "rgba(118, 197, 185, 0.66)", borderRadius: 10, borderSkipped: false }],
			},
			options: {
				indexAxis: "y",
				animation: { duration: 540 },
				plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${ctx.formattedValue} Séries` } } },
				onClick: (_, elements) => {
					if (elements.length > 0) this.bindChartFilter(BROAD_GROUP_KEYS[elements[0].index]);
				},
			},
		});
		this.charts.push(barChart);

		const evolution = stats.weeklyEvolution;
		const lineCanvas = this.createChartCard(contentEl, "Evolução Semanal");
		const lineChart = new Chart(lineCanvas, {
			type: "line",
			data: {
				labels: evolution.map((p) => p.label),
				datasets: [
					{ label: "Séries", data: evolution.map((p) => p.sets), borderColor: "rgba(130, 147, 233, 0.95)", backgroundColor: "rgba(130,147,233,0.15)", fill: true, tension: 0.35 },
					{ label: "Repetições", data: evolution.map((p) => p.repetitions), borderColor: "rgba(118, 197, 185, 0.95)", fill: false, tension: 0.35 },
				],
			},
			options: {
				animation: { duration: 560 },
				plugins: { tooltip: { mode: "index", intersect: false } },
			},
		});
		this.charts.push(lineChart);

		const donutCanvas = this.createChartCard(contentEl, "Distribuição Percentual De Séries");
		const donutChart = new Chart(donutCanvas, {
			type: "doughnut",
			data: {
				labels: BROAD_GROUP_KEYS.map(toPtBrLabel),
				datasets: [{ data: radarData, backgroundColor: ["#9ec5ff", "#9dd9c2", "#c7b7ff", "#b5d8ff", "#d7dde8", "#c2e7df"], borderWidth: 1 }],
			},
			options: {
				animation: { duration: 530 },
				plugins: { legend: { position: "bottom" } },
				onClick: (_, elements) => {
					if (elements.length > 0) this.bindChartFilter(BROAD_GROUP_KEYS[elements[0].index]);
				},
			},
		});
		this.charts.push(donutChart);

		this.renderHeatmap(contentEl, stats.heatmap);
		await this.renderUnknownExerciseSection(contentEl, stats.unknownExercises);
		this.renderWarnings(contentEl, stats.warnings);
	}
}
