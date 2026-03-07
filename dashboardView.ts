import { ItemView, Notice, Setting, WorkspaceLeaf } from "obsidian";
import { Chart, RadarController, RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend } from "chart.js";
import type FitnessAnalyticsPlugin from "./main";
import { BROAD_GROUPS, SPECIFIC_MUSCLES } from "./exerciseLibrary";
import { BROAD_GROUP_KEYS, loadDashboardStats } from "./statsEngine";

Chart.register(RadarController, RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend);

export const DASHBOARD_VIEW_TYPE = "fitness-analytics-dashboard-view";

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

	private createStatCard(parent: HTMLElement, label: string, value: string, delta: number): void {
		const card = parent.createDiv({ cls: "fitness-stat-card" });
		card.createDiv({ cls: "fitness-stat-label", text: label });
		card.createDiv({ cls: "fitness-stat-value", text: value });
		const deltaEl = card.createDiv({ cls: "fitness-stat-delta" });
		const sign = delta > 0 ? "+" : "";
		deltaEl.setText(`${sign}${delta.toFixed(1)}% vs período anterior`);
		deltaEl.toggleClass("is-positive", delta >= 0);
		deltaEl.toggleClass("is-negative", delta < 0);
	}

	private percentDelta(current: number, previous: number): number {
		if (previous === 0 && current === 0) return 0;
		if (previous === 0) return 100;
		return ((current - previous) / previous) * 100;
	}

	private async renderUnknownExerciseSection(parent: HTMLElement, unknownExercises: Array<{ name: string; occurrences: number }>): Promise<void> {
		const section = parent.createDiv({ cls: "fitness-unknown-section" });
		section.createEl("h3", { text: "Exercícios não classificados" });

		if (unknownExercises.length === 0) {
			section.createEl("p", { text: "Tudo classificado! Nenhum exercício pendente." });
			return;
		}

		for (const unknown of unknownExercises) {
			const row = section.createDiv({ cls: "fitness-unknown-row" });
			row.createEl("div", { text: `${unknown.name} (${unknown.occurrences}x)`, cls: "fitness-unknown-title" });

			let selectedMuscle = "não classificado";
			let selectedGroup = "não classificado";
			let aliasesRaw = "";

			new Setting(row)
				.setName("Músculo primário")
				.addDropdown((dropdown) => {
					for (const muscle of SPECIFIC_MUSCLES) dropdown.addOption(muscle, muscle);
					dropdown.setValue(selectedMuscle).onChange((value) => {
						selectedMuscle = value;
					});
				});

			new Setting(row)
				.setName("Grupo muscular")
				.addDropdown((dropdown) => {
					for (const group of BROAD_GROUPS) dropdown.addOption(group, group);
					dropdown.setValue(selectedGroup).onChange((value) => {
						selectedGroup = value;
					});
				});

			new Setting(row)
				.setName("Aliases (separados por vírgula)")
				.addText((text) => {
					text.setPlaceholder("ex: nome alternativo 1, nome alternativo 2").onChange((value) => {
						aliasesRaw = value;
					});
				});

			new Setting(row).addButton((button) =>
				button.setButtonText("Salvar mapeamento").setCta().onClick(async () => {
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
					new Notice(`"${unknown.name}" classificado com sucesso.`);
					await this.renderDashboard();
				})
			);
		}
	}

	private async renderDashboard(): Promise<void> {
		const { contentEl } = this;
		contentEl.empty();

		contentEl.createEl("h2", { text: `Dashboard Fitness (${this.plugin.settings.periodDays} dias)` });

		const stats = await loadDashboardStats(this.app, this.plugin.settings, this.plugin.exerciseLibrary);
		if (stats.current.workouts === 0 && stats.previous.workouts === 0) {
			new Notice("Nenhum treino encontrado para a pasta/período selecionado.");
		}

		const cardsContainer = contentEl.createDiv({ cls: "fitness-stat-grid" });
		this.createStatCard(
			cardsContainer,
			"Treinos",
			String(stats.current.workouts),
			this.percentDelta(stats.current.workouts, stats.previous.workouts)
		);
		this.createStatCard(
			cardsContainer,
			"Duração total (min)",
			String(stats.current.totalDuration),
			this.percentDelta(stats.current.totalDuration, stats.previous.totalDuration)
		);
		this.createStatCard(
			cardsContainer,
			"Volume total",
			Math.round(stats.current.totalVolume).toLocaleString(),
			this.percentDelta(stats.current.totalVolume, stats.previous.totalVolume)
		);
		this.createStatCard(
			cardsContainer,
			"Séries",
			String(stats.current.totalSets),
			this.percentDelta(stats.current.totalSets, stats.previous.totalSets)
		);

		const chartWrapper = contentEl.createDiv({ cls: "fitness-chart-wrapper" });
		chartWrapper.style.height = "340px";
		const canvas = chartWrapper.createEl("canvas");
		const chartData = BROAD_GROUP_KEYS.map((muscle) => stats.current.muscleSets[muscle]);

		this.chart?.destroy();
		this.chart = new Chart(canvas, {
			type: "radar",
			data: {
				labels: BROAD_GROUP_KEYS.map((group) => group[0].toUpperCase() + group.slice(1)),
				datasets: [
					{
						label: "Distribuição de séries por grupo muscular",
						data: chartData,
						backgroundColor: "rgba(75, 192, 192, 0.2)",
						borderColor: "rgba(75, 192, 192, 1)",
						borderWidth: 2,
						pointRadius: 4,
					},
				],
			},
			options: {
				responsive: true,
				maintainAspectRatio: false,
				scales: {
					r: {
						beginAtZero: true,
						ticks: {
							precision: 0,
						},
					},
				},
			},
		});

		await this.renderUnknownExerciseSection(contentEl, stats.unknownExercises);
	}
}
