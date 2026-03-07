import { ItemView, Notice, Setting, WorkspaceLeaf } from "obsidian";
import { Chart, RadarController, RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend } from "chart.js";
import type FitnessAnalyticsPlugin from "./main";
import { BROAD_GROUPS, SPECIFIC_MUSCLES } from "./exerciseLibrary";
import { BROAD_GROUP_KEYS, loadDashboardStats } from "./statsEngine";

Chart.register(RadarController, RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend);

export const DASHBOARD_VIEW_TYPE = "fitness-analytics-dashboard-view";

function toPtBrLabel(value: string): string {
	return value
		.split(" ")
		.map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
		.join(" ");
}

interface MetricCardData {
	label: string;
	current: number;
	previous: number;
	format?: (value: number) => string;
}

export class DashboardView extends ItemView {
	plugin: FitnessAnalyticsPlugin;
	chart: Chart | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: FitnessAnalyticsPlugin) {
		super(leaf);
		this.plugin = plugin;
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
		this.chart?.destroy();
		this.chart = null;
	}

	async refresh(): Promise<void> {
		await this.renderDashboard();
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
		const formatter = data.format ?? ((value) => Math.round(value).toString());
		card.createDiv({ cls: "fitness-stat-label", text: data.label });
		card.createDiv({ cls: "fitness-stat-value", text: formatter(data.current) });
		const comparison = card.createDiv({ cls: "fitness-stat-delta" });
		comparison.setText(this.buildComparisonText(data.current, data.previous, formatter));
		comparison.toggleClass("is-positive", data.current >= data.previous);
		comparison.toggleClass("is-negative", data.current < data.previous);
	}

	private computeRadarMax(values: number[]): number {
		const highest = Math.max(...values, 0);
		if (highest <= 0) return 10;
		const raw = highest * 1.25;
		const power = Math.pow(10, Math.floor(Math.log10(raw)));
		return Math.ceil(raw / power) * power;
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
					dropdown.setValue(selectedMuscle).onChange((value) => {
						selectedMuscle = value;
					});
				});

			new Setting(row)
				.setName("Grupo Muscular")
				.addDropdown((dropdown) => {
					for (const group of BROAD_GROUPS) dropdown.addOption(group, toPtBrLabel(group));
					dropdown.setValue(selectedGroup).onChange((value) => {
						selectedGroup = value;
					});
				});

			new Setting(row)
				.setName("Nomes Alternativos")
				.setDesc("Separe por vírgula")
				.addText((text) => {
					text.setPlaceholder("Nome Alternativo 1, Nome Alternativo 2").onChange((value) => {
						aliasesRaw = value;
					});
				});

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
			section.createEl("p", {
				text: `${warning.filePath}: ${warning.message}`,
				cls: "fitness-warning-item",
			});
		}
		new Notice("Alguns treinos não puderam ser lidos corretamente. Verifique a seção Avisos De Leitura.", 7000);
	}

	private async renderDashboard(): Promise<void> {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("fitness-dashboard-root");

		contentEl.createEl("h2", { text: `Dashboard Fitness (${this.plugin.settings.periodDays} Dias)` });

		const stats = await loadDashboardStats(this.app, this.plugin.settings, this.plugin.exerciseLibrary);
		if (stats.current.workouts === 0 && stats.previous.workouts === 0) {
			new Notice("Nenhum Treino Encontrado Para A Pasta/Período Selecionado.");
		}

		const cardsContainer = contentEl.createDiv({ cls: "fitness-stat-grid" });
		const metrics: MetricCardData[] = [
			{ label: "Treinos", current: stats.current.workouts, previous: stats.previous.workouts },
			{
				label: "Tempo Acumulado",
				current: stats.current.totalDuration,
				previous: stats.previous.totalDuration,
				format: (value) => `${Math.round(value)} Min`,
			},
			{
				label: "Repetições Acumuladas",
				current: stats.current.totalRepetitions,
				previous: stats.previous.totalRepetitions,
			},
			{ label: "Séries", current: stats.current.totalSets, previous: stats.previous.totalSets },
			{ label: "Exercícios", current: stats.current.totalExercises, previous: stats.previous.totalExercises },
		];

		for (const metric of metrics) {
			this.createMetricCard(cardsContainer, metric);
		}

		const chartSection = contentEl.createDiv({ cls: "fitness-section fitness-chart-section" });
		chartSection.createEl("h3", { text: "Distribuição De Séries Por Grupo Muscular" });
		const chartWrapper = chartSection.createDiv({ cls: "fitness-chart-wrapper" });
		const canvas = chartWrapper.createEl("canvas");
		const chartData = BROAD_GROUP_KEYS.map((muscle) => stats.current.muscleSets[muscle]);
		const radarMax = this.computeRadarMax(chartData);

		this.chart?.destroy();
		this.chart = new Chart(canvas, {
			type: "radar",
			data: {
				labels: BROAD_GROUP_KEYS.map((group) => group[0].toUpperCase() + group.slice(1)),
				datasets: [
					{
						label: "Séries",
						data: chartData,
						backgroundColor: "rgba(120, 130, 255, 0.20)",
						borderColor: "rgba(120, 130, 255, 1)",
						borderWidth: 3,
						pointRadius: 4,
						pointHoverRadius: 6,
						pointBackgroundColor: "rgba(120, 130, 255, 1)",
					},
				],
			},
			options: {
				responsive: true,
				maintainAspectRatio: false,
				layout: {
					padding: {
						top: 20,
						right: 24,
						bottom: 20,
						left: 24,
					},
				},
				plugins: {
					legend: {
						display: true,
						labels: {
							boxWidth: 14,
							padding: 14,
						},
					},
				},
				scales: {
					r: {
						beginAtZero: true,
						max: radarMax,
						angleLines: {
							lineWidth: 1.5,
						},
						grid: {
							lineWidth: 1.2,
						},
						pointLabels: {
							font: {
								size: 13,
								weight: "600",
							},
							padding: 8,
						},
						ticks: {
							precision: 0,
							stepSize: Math.max(1, Math.ceil(radarMax / 6)),
							backdropPadding: 3,
						},
					},
				},
			},
		});

		await this.renderUnknownExerciseSection(contentEl, stats.unknownExercises);
		this.renderWarnings(contentEl, stats.warnings);
	}
}
