import { Notice, Plugin, TAbstractFile, TFile, WorkspaceLeaf, debounce } from "obsidian";
import { DASHBOARD_VIEW_TYPE, DashboardView } from "./dashboardView";
import { ExerciseLibraryEntry, ExerciseLibraryService } from "./exerciseLibrary";
import { DEFAULT_SETTINGS, FitnessAnalyticsSettingTab, FitnessAnalyticsSettings } from "./settings";

export default class FitnessAnalyticsPlugin extends Plugin {
	settings: FitnessAnalyticsSettings;
	exerciseLibrary: ExerciseLibraryService;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.exerciseLibrary = new ExerciseLibraryService(this);
		await this.exerciseLibrary.load();

		this.registerView(DASHBOARD_VIEW_TYPE, (leaf) => new DashboardView(leaf, this));

		this.addRibbonIcon("activity", "Abrir Dashboard Fitness", async () => {
			await this.activateView();
		});

		this.addCommand({
			id: "open-fitness-dashboard",
			name: "Abrir Dashboard Fitness",
			callback: async () => {
				await this.activateView();
			},
		});

		this.addSettingTab(new FitnessAnalyticsSettingTab(this.app, this));

		const refreshDebounced = debounce(async () => {
			await this.refreshAllDashboards();
		}, 600, true);

		const shouldTrackFile = (file: TAbstractFile): boolean =>
			file instanceof TFile && file.extension === "md" && file.path.startsWith(`${this.settings.workoutsFolder}/`);

		this.registerEvent(
			this.app.vault.on("create", (file) => {
				if (shouldTrackFile(file)) refreshDebounced();
			})
		);
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (shouldTrackFile(file)) refreshDebounced();
			})
		);
		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				if (shouldTrackFile(file)) refreshDebounced();
			})
		);
		this.registerEvent(
			this.app.vault.on("rename", (file) => {
				if (shouldTrackFile(file)) refreshDebounced();
			})
		);
	}

	onunload(): void {
		this.app.workspace.detachLeavesOfType(DASHBOARD_VIEW_TYPE);
	}

	async activateView(): Promise<void> {
		let leaf: WorkspaceLeaf | null = this.app.workspace.getLeavesOfType(DASHBOARD_VIEW_TYPE)[0] ?? null;

		if (!leaf) {
			leaf = this.app.workspace.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: DASHBOARD_VIEW_TYPE, active: true });
		}

		this.app.workspace.revealLeaf(leaf);
		const view = leaf.view;
		if (view instanceof DashboardView) {
			await view.refresh();
		}
	}

	async refreshAllDashboards(): Promise<void> {
		const leaves = this.app.workspace.getLeavesOfType(DASHBOARD_VIEW_TYPE);
		for (const leaf of leaves) {
			if (leaf.view instanceof DashboardView) {
				await leaf.view.refresh();
			}
		}
	}

	getExerciseLibraryEntries(): ExerciseLibraryEntry[] {
		return this.exerciseLibrary.getEntries();
	}

	async upsertExerciseLibraryEntry(entry: ExerciseLibraryEntry): Promise<void> {
		await this.exerciseLibrary.upsert(entry);
		new Notice(`Exercício "${entry.name}" Salvo Na Biblioteca.`);
		await this.refreshAllDashboards();
	}

	async deleteExerciseLibraryEntry(name: string): Promise<void> {
		await this.exerciseLibrary.deleteByName(name);
		new Notice(`Exercício "${name}" Removido Da Biblioteca.`);
		await this.refreshAllDashboards();
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
