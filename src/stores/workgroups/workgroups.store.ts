import { create } from "zustand";
import { Workgroup } from "../../interfaces/Workgroup";
import { devtools, persist } from "zustand/middleware";
import { onValue, ref } from "firebase/database";
import { db } from "../../firebase/firebase.config";

let unsubscribe: (() => void) | undefined;

interface WorkgroupState {
  workgroups: Workgroup[] | null;
  hasHydrated: boolean;
  loadWorkgroups: () => void;
  setWorkgroups: (workgroup: Workgroup[]) => void;
  setHasHydrated: (hasHydrated: boolean) => void;
}

export const useWorkgroupStore = create<WorkgroupState>()(
  persist(
    devtools((set) => ({
      workgroups: [],
      hasHydrated: false,
      loadWorkgroups: async () => {
        try {
          const usersRef = ref(db, "workgroups");
          unsubscribe?.();
          unsubscribe = onValue(usersRef, (snapshot) => {
            const snapshotValue = snapshot.val();
            const data = snapshotValue
              ? (Object.values(snapshotValue) as Workgroup[])
              : [];

            if (data.length > 0) {
              set({ workgroups: data });
            } else set({ workgroups: [] });
          });
        } catch (error) {
          console.error("Error al intentar cargar los grupos de trabajo. ", {
            error,
          });
          set({ workgroups: [] });
        }
      },
      setWorkgroups: (workgroups: Workgroup[]) => set(() => ({ workgroups })),
      setHasHydrated: (hasHydrated: boolean) => set(() => ({ hasHydrated })),
    })), {
      name: 'workgroups-storage',
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
        state?.loadWorkgroups();
      },
    }
  )
);
