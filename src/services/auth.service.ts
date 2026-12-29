import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInAnonymously,
  deleteUser,
  getAuth,
  inMemoryPersistence,
  setPersistence,
} from "firebase/auth";
import { deleteApp, initializeApp } from "firebase/app";
import { auth } from "../firebase/firebase.config";
import { FirebaseSignInOrCreateResponse } from "../interfaces/FirebaseSignInOrCreateResponse";
import { db } from "../firebase/firebase.config";
import { ref, set, get } from "firebase/database";
import { User } from "../interfaces/User";
import { ServiceResponse } from "../interfaces/Shared";

/** Clave que nadie conoce: la persona elige la suya con el enlace que le llega por correo. */
const randomPassword = () =>
  `aA1!${Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("")}`;

export class AuthService {
  /**
   * Crea la cuenta en una conexión aparte, porque Firebase inicia sesión con cada cuenta que crea.
   * Así el administrador conserva la suya y es quien guarda la ficha del usuario nuevo.
   */
  static async createUser(user: User): Promise<ServiceResponse> {
    const app = initializeApp(auth.app.options, `alta-${Date.now()}`);
    try {
      const signUpAuth = getAuth(app);
      signUpAuth.languageCode = "es";
      await setPersistence(signUpAuth, inMemoryPersistence);
      const { user: account } = await createUserWithEmailAndPassword(signUpAuth, user.email, randomPassword());

      try {
        await set(ref(db, `users/${account.uid}`), { ...user, id: account.uid, key: account.uid, isActive: true });
      } catch (dbError) {
        // Sin ficha la cuenta no sirve y bloquearía un segundo intento con el mismo correo
        await deleteUser(account).catch((error) => console.error("Cuenta sin ficha", error));
        throw dbError;
      }

      try {
        await sendPasswordResetEmail(signUpAuth, user.email);
        return {
          result: "OK",
          message: `Usuario creado. Enviamos un correo a ${user.email} para que elija su contraseña.`,
        };
      } catch (mailError) {
        console.error("Error enviando el correo de contraseña", mailError);
        return {
          result: "OK",
          message: "Usuario creado, pero no se pudo enviar el correo para elegir la contraseña. Envíalo desde la consola de Firebase, en Authentication.",
        };
      }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (error: any) {
      console.error("Error creando usuario", error);
      return {
        result: "ERROR",
        errorMessage: error?.code?.includes("auth/email-already-in-use")
          ? "Este usuario ya fue creado!"
          : "Error al intentar crear usuario",
      };
    } finally {
      await deleteApp(app).catch(() => undefined);
    }
  }

  static async signIn(
    email: string,
    pass: string
  ): Promise<FirebaseSignInOrCreateResponse> {
    try {
      const userLoggedIn = await signInWithEmailAndPassword(auth, email.toLowerCase().trim(), pass);
      const users: User[] =  Object.values((await get(ref(db, 'users'))).val());
      const userDB = users?.filter((u) => u.email.toLowerCase() === email.toLowerCase().trim())[0];
      
      if (!userDB) {
        const msg = `El usuario "${email}" no está registrado.`;
        console.error(msg);
        return {
          result: "ERROR",
          error: msg
        };
      } else if (userDB && !userDB.isActive) {
        const msg = `El usuario "${email}" está inactivo. Comuníquese con el administrador!`;
        console.error(msg);
        return {
          result: "ERROR",
          error: msg
        };
      }

      return {
        result: 'OK',
        firebaseUser: userLoggedIn.user,
        user: userDB,
      }
    } catch (error: any) {
      console.error(error);
      // Pasar el código de error original de Firebase para que el componente pueda traducirlo
      const errorCode = error?.code || "";
      const errorMessage = error?.message || "";
      return {
        result: "ERROR",
        error: errorCode || errorMessage || "auth/unknown-error",
      };
    }
  }

  static async changePassword(userEmail: string): Promise<ServiceResponse> {
    try {
      await sendPasswordResetEmail(auth, userEmail);
      return {
        result: 'OK'
      }
    } catch (error) {
      console.error('Error enviando correo para cambiar contraseña', {error});
      return {
        result: 'ERROR',
        errorMessage: 'Error enviando correo para cambiar contraseña'
      }
    }
  }

  static async LogOut(): Promise<ServiceResponse> {
    try {
      await auth.signOut();
      return {
        result: "OK",
      };
    } catch (error) {
      console.error(
        `Error cerrando sesión - [currentUserUid: ${auth.currentUser?.uid}]`,
        error
      );
      return {
        result: "ERROR",
        errorMessage: "Error cerrando sesión",
      };
    }
  }

  static async signInAnonymously(): Promise<ServiceResponse & { user?: any }> {
    try {
      // Quien ya entró al CRM conserva su sesión al abrir un formato público
      await auth.authStateReady();
      if (auth.currentUser && !auth.currentUser.isAnonymous) return { result: "OK", user: auth.currentUser };

      const response = await signInAnonymously(auth);
      return {
        result: "OK",
        user: response.user
      };
    } catch (error) {
      console.error("Error en autenticación anónima", error);
      return {
        result: "ERROR",
        errorMessage: "Error en autenticación anónima"
      };
    }
  }
}
