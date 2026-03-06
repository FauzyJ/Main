import { App, PluginSettingTab, Setting } from "obsidian";
import { BROAD_GROUPS, SPECIFIC_MUSCLES } from "./exerciseLibrary";
import type FitnessAnalyticsPlugin from "./main";

export interface FitnessAnalyticsSettings {
	workoutsFolder: string;
	periodDays: 7 | 30;
}

export const DEFAULT_SETTINGS: FitnessAnalyticsSettings = {
	workoutsFolder: "Workouts",
	periodDays: 7,
};

export class FitnessAnalyticsSettingTab extends PluginSettingTab {
	plugin: FitnessAnalyticsPlugin;

	constructor(app: App, plugin: FitnessAnalyticsPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl("h2", { text: "Dashboard Fitness" });

		new Setting(containerEl)
			.setName("Pasta de treinos")
			.setDesc("Pasta com notas markdown de treino.")
			.addText((text) =>
				text
					.setPlaceholder("Workouts")
					.setValue(this.plugin.settings.workoutsFolder)
					.onChange(async (value) => {
						this.plugin.settings.workoutsFolder = value.trim() || DEFAULT_SETTINGS.workoutsFolder;
						await this.plugin.saveSettings();
						await this.plugin.refreshAllDashboards();
					})
			);

		new Setting(containerEl)
			.setName("Período do dashboard")
			.setDesc("Janela usada para agregar estatísticas.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("7", "Últimos 7 dias")
					.addOption("30", "Últimos 30 dias")
					.setValue(String(this.plugin.settings.periodDays))
					.onChange(async (value) => {
						const parsed = Number(value);
						this.plugin.settings.periodDays = parsed === 30 ? 30 : 7;
						await this.plugin.saveSettings();
						await this.plugin.refreshAllDashboards();
					})
			);

		containerEl.createEl("h3", { text: "Biblioteca de exercícios" });
		containerEl.createEl("p", {
			text: "Edite, adicione ou remova exercícios para melhorar a classificação automática.",
		});

		const addContainer = containerEl.createDiv({ cls: "fitness-library-add" });
		let newName = "";
		let newAliases = "";
		let newPrimaryMuscle = "não classificado";
		let newBroadGroup = "não classificado";
		let newEquipment = "";
		let newCategory = "";
		let newSecondary = "";

		new Setting(addContainer).setName("Adicionar exercício").addText((text) =>
			text.setPlaceholder("Nome do exercício").onChange((value) => {
				newName = value;
			})
		);
		new Setting(addContainer).setName("Aliases").addText((text) =>
			text.setPlaceholder("alias1, alias2").onChange((value) => {
				newAliases = value;
			})
		);
		new Setting(addContainer).setName("Músculo primário").addDropdown((dropdown) => {
			for (const muscle of SPECIFIC_MUSCLES) dropdown.addOption(muscle, muscle);
			dropdown.setValue(newPrimaryMuscle).onChange((value) => (newPrimaryMuscle = value));
		});
		new Setting(addContainer).setName("Grupo muscular").addDropdown((dropdown) => {
			for (const group of BROAD_GROUPS) dropdown.addOption(group, group);
			dropdown.setValue(newBroadGroup).onChange((value) => (newBroadGroup = value));
		});
		new Setting(addContainer).setName("Músculos secundários").addText((text) =>
			text.setPlaceholder("músculo1, músculo2").onChange((value) => {
				newSecondary = value;
			})
		);
		new Setting(addContainer).setName("Equipamento").addText((text) =>
			text.setPlaceholder("máquina, barra, halter...").onChange((value) => {
				newEquipment = value;
			})
		);
		new Setting(addContainer).setName("Categoria").addText((text) =>
			text.setPlaceholder("isolado, composto...").onChange((value) => {
				newCategory = value;
			})
		);
		new Setting(addContainer).addButton((button) =>
			button
				.setButtonText("Salvar novo exercício")
				.setCta()
				.onClick(async () => {
					if (!newName.trim()) return;
					await this.plugin.upsertExerciseLibraryEntry({
						name: newName,
						aliases: newAliases
							.split(",")
							.map((item) => item.trim())
							.filter(Boolean),
						primaryMuscle: newPrimaryMuscle,
						secondaryMuscles: newSecondary
							.split(",")
							.map((item) => item.trim())
							.filter(Boolean),
						broadGroup: newBroadGroup,
						equipment: newEquipment,
						category: newCategory,
					});
					this.display();
				})
		);

		const entries = this.plugin.getExerciseLibraryEntries();
		for (const entry of entries) {
			const box = containerEl.createDiv({ cls: "fitness-library-item" });
			box.createEl("h4", { text: entry.name });

			let editName = entry.name;
			let editAliases = entry.aliases.join(", ");
			let editPrimary = entry.primaryMuscle;
			let editBroad = entry.broadGroup;
			let editSecondary = entry.secondaryMuscles.join(", ");
			let editEquipment = entry.equipment;
			let editCategory = entry.category;

			new Setting(box).setName("Nome").addText((text) => text.setValue(editName).onChange((value) => (editName = value)));
			new Setting(box).setName("Aliases").addText((text) => text.setValue(editAliases).onChange((value) => (editAliases = value)));
			new Setting(box).setName("Músculo primário").addDropdown((dropdown) => {
				for (const muscle of SPECIFIC_MUSCLES) dropdown.addOption(muscle, muscle);
				dropdown.setValue(editPrimary).onChange((value) => (editPrimary = value));
			});
			new Setting(box).setName("Grupo muscular").addDropdown((dropdown) => {
				for (const group of BROAD_GROUPS) dropdown.addOption(group, group);
				dropdown.setValue(editBroad).onChange((value) => (editBroad = value));
			});
			new Setting(box)
				.setName("Músculos secundários")
				.addText((text) => text.setValue(editSecondary).onChange((value) => (editSecondary = value)));
			new Setting(box).setName("Equipamento").addText((text) => text.setValue(editEquipment).onChange((value) => (editEquipment = value)));
			new Setting(box).setName("Categoria").addText((text) => text.setValue(editCategory).onChange((value) => (editCategory = value)));
			new Setting(box)
				.addButton((button) =>
					button.setButtonText("Salvar").setCta().onClick(async () => {
						await this.plugin.upsertExerciseLibraryEntry({
							name: editName,
							aliases: editAliases
								.split(",")
								.map((item) => item.trim())
								.filter(Boolean),
							primaryMuscle: editPrimary,
							secondaryMuscles: editSecondary
								.split(",")
								.map((item) => item.trim())
								.filter(Boolean),
							broadGroup: editBroad,
							equipment: editEquipment,
							category: editCategory,
						});
						if (editName !== entry.name) {
							await this.plugin.deleteExerciseLibraryEntry(entry.name);
						}
						this.display();
					})
				)
				.addButton((button) =>
					button.setButtonText("Excluir").setClass("mod-warning").onClick(async () => {
						await this.plugin.deleteExerciseLibraryEntry(entry.name);
						this.display();
					})
				);
		}
	}
}
