import { ItemView, Notice, Setting, WorkspaceLeaf } from "obsidian";
import {
	BarController,
	BarElement,
	CategoryScale,
	Chart,
	DoughnutController,
	ArcElement,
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
	BarController,
	BarElement,
	CategoryScale,
	DoughnutController,
	ArcElement,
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
}

function toPtBrLabel(value: string): string {
	return value
		.split(" ")
		.map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
		.join(" ");
}

function bodySvg(face: "frente" | "costas"): string {
	if (face === "frente") {
		return `<svg viewBox="0 0 220 420" class="fitness-body-svg">
		<circle cx="110" cy="45" r="28" fill="currentColor" opacity="0.18" />
		<rect data-group="ombros" x="65" y="82" width="90" height="32" rx="16" />
		<rect data-group="peito" x="75" y="116" width="70" height="48" rx="14" />
		<rect data-group="core" x="85" y="168" width="50" height="62" rx="14" />
		<rect data-group="braços" x="35" y="112" width="26" height="105" rx="13" />
		<rect data-group="braços" x="159" y="112" width="26" height="105" rx="13" />
		<rect data-group="pernas" x="78" y="236" width="28" height="125" rx="14" />
		<rect data-group="pernas" x="114" y="236" width="28" height="125" rx="14" />
		</svg>`;
	}
	return `<svg viewBox="0 0 220 420" class="fitness-body-svg">
	<circle cx="110" cy="45" r="28" fill="currentColor" opacity="0.18" />
	<rect data-group="ombros" x="65" y="82" width="90" height="32" rx="16" />
	<rect data-group="costas" x="74" y="116" width="72" height="92" rx="14" />
	<rect data-group="core" x="85" y="210" width="50" height="44" rx="14" />
	<rect data-group="braços" x="35" y="112" width="26" height="105" rx="13" />
	<rect data-group="braços" x="159" y="112" width="26" height="105" rx="13" />
	<rect data-group="pernas" x="78" y="258" width="28" height="103" rx="14" />
	<rect data-group="pernas" x="114" y="258" width="28" height="103" rx="14" />
	</svg>`;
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
			{ key: "7_dias", label: "7 Dias" },
			{ key: "30_dias", label: "30 Dias" },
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

	private renderBodyMap(
		parent: HTMLElement,
		muscleData: Record<string, { sets: number; repetitions: number; exercises: string[] }>
	): void {
		const section = parent.createDiv({ cls: "fitness-section" });
		section.createEl("h3", { text: "Mapa Corporal Interativo" });
		const top = section.createDiv({ cls: "fitness-body-top" });
		const toggle = top.createEl("button", { text: this.bodyFace === "frente" ? "Ver Costas" : "Ver Frente", cls: "fitness-filter-chip" });
		toggle.onclick = async () => {
			this.bodyFace = this.bodyFace === "frente" ? "costas" : "frente";
			await this.renderDashboard();
		};

		const mapWrap = section.createDiv({ cls: "fitness-body-map" });
		mapWrap.innerHTML = bodySvg(this.bodyFace);
		const tooltip = section.createDiv({ cls: "fitness-map-tooltip" });

		const groupValues = BROAD_GROUP_KEYS.map((key) => muscleData[key]?.sets ?? 0);
		const maxValue = Math.max(...groupValues, 1);

		for (const element of mapWrap.querySelectorAll<SVGElement>("[data-group]")) {
			const group = element.getAttribute("data-group") as keyof typeof muscleData;
			const info = muscleData[group] ?? { sets: 0, repetitions: 0, exercises: [] };
			const ratio = info.sets / maxValue;
			element.style.fill = `rgba(129, 178, 255, ${0.18 + ratio * 0.62})`;
			element.style.stroke = "rgba(130, 140, 200, 0.55)";
			element.style.strokeWidth = "2";
			element.style.cursor = "pointer";

			element.addEventListener("mouseenter", () => {
				const exercisesText = info.exercises.slice(0, 3).join(", ") || "Sem Exercícios";
				tooltip.setText(`${toPtBrLabel(String(group))}: ${info.sets} Séries | ${info.repetitions} Repetições | ${exercisesText}`);
			});
			element.addEventListener("mouseleave", () => {
				tooltip.setText("Passe O Mouse Para Ver Detalhes");
			});
			element.addEventListener("click", async () => {
				this.selectedKey = String(group);
				this.focusMode = "grupos";
				await this.renderDashboard();
			});
		}
		tooltip.setText("Passe O Mouse Para Ver Detalhes");
	}

	private createChartCard(parent: HTMLElement, title: string): HTMLCanvasElement {
		const section = parent.createDiv({ cls: "fitness-section" });
		section.createEl("h3", { text: title });
		const wrapper = section.createDiv({ cls: "fitness-chart-wrapper" });
		return wrapper.createEl("canvas");
	}

	private renderHeatmap(parent: HTMLElement, heatmap: HeatmapCell[]): void {
		const section = parent.createDiv({ cls: "fitness-section" });
		section.createEl("h3", { text: "Heatmap De Frequência" });
		const weekOrder = [...new Set(heatmap.map((cell) => cell.weekLabel))].sort();
		const grid = section.createDiv({ cls: "fitness-heatmap-grid" });
		const max = Math.max(1, ...heatmap.map((cell) => cell.workouts));

		for (let weekday = 1; weekday <= 7; weekday += 1) {
			for (const week of weekOrder) {
				const cell = heatmap.find((item) => item.weekLabel === week && item.weekday === weekday);
				const value = cell?.workouts ?? 0;
				const box = grid.createDiv({ cls: "fitness-heatmap-cell" });
				box.style.background = `rgba(115, 189, 177, ${0.1 + (value / max) * 0.75})`;
				box.setAttr("aria-label", `${week} | Dia ${weekday}: ${value} Treinos`);
				box.setText(String(value || ""));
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
				.setName("Músculo Primário")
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
		for (const warning of warnings.slice(0, 5)) {
			section.createEl("p", { text: `${warning.filePath}: ${warning.message}`, cls: "fitness-warning-item" });
		}
		new Notice("Alguns Treinos Não Puderam Ser Lidos Corretamente. Verifique A Seção De Avisos.", 6000);
	}

	private bindChartFilter(label: string): void {
		this.selectedKey = label.toLowerCase();
		this.focusMode = "grupos";
		void this.renderDashboard();
	}

	private async renderDashboard(): Promise<void> {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("fitness-dashboard-root");
		this.destroyCharts();

		contentEl.createEl("h2", { text: "Dashboard Fitness Premium" });
		this.createFilterButtons(contentEl);

		const stats = await loadDashboardStats(this.app, this.plugin.settings, this.plugin.exerciseLibrary, {
			preset: this.preset,
			focusMode: this.focusMode,
			filterKey: this.selectedKey,
		});

		if (stats.current.workouts === 0 && stats.previous.workouts === 0) {
			new Notice("Nenhum Treino Encontrado Para O Filtro Atual.");
		}

		const cardsContainer = contentEl.createDiv({ cls: "fitness-stat-grid" });
		const metrics: MetricCardData[] = [
			{ label: "Treinos", current: stats.current.workouts, previous: stats.previous.workouts, accent: "#9ec5ff" },
			{ label: "Tempo Acumulado", current: stats.current.totalDuration, previous: stats.previous.totalDuration, format: (v) => `${Math.round(v)} Min`, accent: "#9dd9c2" },
			{ label: "Repetições Acumuladas", current: stats.current.totalRepetitions, previous: stats.previous.totalRepetitions, accent: "#c7b7ff" },
			{ label: "Séries", current: stats.current.totalSets, previous: stats.previous.totalSets, accent: "#b5d8ff" },
			{ label: "Exercícios", current: stats.current.totalExercises, previous: stats.previous.totalExercises, accent: "#cce2ff" },
		];
		for (const metric of metrics) this.createMetricCard(cardsContainer, metric);

		this.renderBodyMap(contentEl, stats.current.muscleGroups);

		const radarData = BROAD_GROUP_KEYS.map((key) => stats.current.muscleGroups[key].sets);
		const radarCanvas = this.createChartCard(contentEl, "Radar De Séries Por Grupo");
		const radarChart = new Chart(radarCanvas, {
			type: "radar",
			data: {
				labels: BROAD_GROUP_KEYS.map(toPtBrLabel),
				datasets: [{ label: "Séries", data: radarData, backgroundColor: "rgba(128,173,255,0.22)", borderColor: "rgba(128,173,255,0.9)", borderWidth: 3, pointRadius: 4 }],
			},
			options: {
				animation: { duration: 550 },
				plugins: { tooltip: { callbacks: { label: (ctx) => `${ctx.formattedValue} Séries` } } },
				scales: { r: { beginAtZero: true, max: this.computeRadarMax(radarData), ticks: { precision: 0 } } },
				onClick: (_, elements) => {
					if (elements.length > 0) {
						const index = elements[0].index;
						this.bindChartFilter(BROAD_GROUP_KEYS[index]);
					}
				},
			},
		});
		this.charts.push(radarChart);

		const barCanvas = this.createChartCard(contentEl, "Séries Por Grupo Muscular");
		const barChart = new Chart(barCanvas, {
			type: "bar",
			data: {
				labels: BROAD_GROUP_KEYS.map(toPtBrLabel),
				datasets: [{ label: "Séries", data: radarData, backgroundColor: "rgba(121,199,187,0.55)", borderRadius: 8 }],
			},
			options: {
				indexAxis: "y",
				animation: { duration: 500 },
				plugins: { legend: { display: false } },
				onClick: (_, elements) => {
					if (elements.length > 0) this.bindChartFilter(BROAD_GROUP_KEYS[elements[0].index]);
				},
			},
		});
		this.charts.push(barChart);

		const evolutionCanvas = this.createChartCard(contentEl, "Evolução Semanal");
		const evolution = stats.weeklyEvolution;
		const evolutionChart = new Chart(evolutionCanvas, {
			type: "line",
			data: {
				labels: evolution.map((p) => p.label),
				datasets: [
					{ label: "Séries", data: evolution.map((p) => p.sets), borderColor: "rgba(130,147,233,0.95)", tension: 0.35, fill: true, backgroundColor: "rgba(130,147,233,0.15)" },
					{ label: "Repetições", data: evolution.map((p) => p.repetitions), borderColor: "rgba(115,189,177,0.95)", tension: 0.35, fill: false },
				],
			},
			options: { animation: { duration: 520 }, plugins: { tooltip: { mode: "index" } } },
		});
		this.charts.push(evolutionChart);

		const donutCanvas = this.createChartCard(contentEl, "Participação De Séries");
		const donutChart = new Chart(donutCanvas, {
			type: "doughnut",
			data: {
				labels: BROAD_GROUP_KEYS.map(toPtBrLabel),
				datasets: [
					{
						data: radarData,
						backgroundColor: ["#9ec5ff", "#9dd9c2", "#c7b7ff", "#b5d8ff", "#d0d6ea", "#c2e7df"],
						borderWidth: 1,
					},
				],
			},
			options: {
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
