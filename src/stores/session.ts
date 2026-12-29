import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase/firebase.config";
import { useProjectsStore } from "./projects/projects.store";
import { useTasksStore } from "./tasks/tasks.store";
import { useUsersStore } from "./users/users.store";
import { useWorkgroupStore } from "./workgroups/workgroups.store";

/**
 * Vuelve a leer los datos compartidos cuando alguien inicia sesión.
 *
 * Los stores se suscriben al abrir la página. Si la base exige sesión, esa lectura se rechaza y Firebase no la
 * repite: sin esto, tras entrar quedaría en pantalla la copia guardada en el navegador hasta recargar.
 */
export const watchSession = () =>
  onAuthStateChanged(auth, (user) => {
    if (!user || user.isAnonymous) return; // los formatos públicos no necesitan estos datos
    useUsersStore.getState().loadUsers();
    useWorkgroupStore.getState().loadWorkgroups();
    useProjectsStore.getState().loadProjects();
    useTasksStore.getState().loadTasks();
  });
