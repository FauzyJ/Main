import { Notice, Plugin, WorkspaceLeaf } from "obsidian";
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

		this.addRibbonIcon("activity", "Abrir dashboard fitness", async () => {
			await this.activateView();
		});

		this.addCommand({
			id: "open-fitness-dashboard",
			name: "Abrir dashboard fitness",
			callback: async () => {
				await this.activateView();
			},
		});

		this.addSettingTab(new FitnessAnalyticsSettingTab(this.app, this));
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
		new Notice(`Exercício "${entry.name}" salvo na biblioteca.`);
		await this.refreshAllDashboards();
	}

	async deleteExerciseLibraryEntry(name: string): Promise<void> {
		await this.exerciseLibrary.deleteByName(name);
		new Notice(`Exercício "${name}" removido da biblioteca.`);
		await this.refreshAllDashboards();
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
