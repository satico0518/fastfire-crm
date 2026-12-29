import { onAuthStateChanged } from "firebase/auth";
import { onValue } from "firebase/database";
import { useUsersStore } from "../users/users.store";
import { useWorkgroupStore } from "../workgroups/workgroups.store";
import { watchSession } from "../session";

jest.mock("../../firebase/firebase.config", () => ({ auth: {}, db: {} }));
jest.mock("firebase/auth", () => ({ onAuthStateChanged: jest.fn() }));

const base: Record<string, unknown> = {
  users: { u1: { key: "u1", firstName: "Auxiliar Uno" } },
  workgroups: { g1: { key: "g1", name: "Cotizaciones (prueba)" } },
};
jest.mock("firebase/database", () => ({
  ref: jest.fn((_db: unknown, path: string) => path),
  onValue: jest.fn(),
}));

const signIn = (user: unknown) => {
  watchSession();
  const [, notify] = (onAuthStateChanged as jest.Mock).mock.calls.at(-1);
  notify(user);
};

describe("watchSession", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (onValue as jest.Mock).mockImplementation((path: string, next: (s: { val: () => unknown }) => void) => {
      next({ val: () => base[path] ?? null });
      return jest.fn();
    });
    // Copia que quedó en el navegador de otra base.
    useUsersStore.setState({ users: [{ key: "viejo" }] as never });
    useWorkgroupStore.setState({ workgroups: [{ key: "viejo" }] as never });
  });

  test("al iniciar sesión reemplaza la copia guardada por los datos de la base", () => {
    signIn({ uid: "u1", isAnonymous: false });
    expect(useUsersStore.getState().users).toEqual([{ key: "u1", firstName: "Auxiliar Uno" }]);
    expect(useWorkgroupStore.getState().workgroups).toEqual([{ key: "g1", name: "Cotizaciones (prueba)" }]);
  });

  test.each([null, { uid: "x", isAnonymous: true }])("sin sesión propia no lee nada (%p)", (user) => {
    signIn(user);
    expect(onValue).not.toHaveBeenCalled();
  });
});
