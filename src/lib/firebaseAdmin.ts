import "server-only";

import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const projectId = "a-genda-be3d9";

export function getFirebaseAdmin() {
  const credentials = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON;
  const app = getApps().find(({ name }) => name === projectId) ?? initializeApp({
    projectId,
    credential: credentials ? cert(credentialsToOptions(credentials)) : applicationDefault(),
  }, projectId);
  return { auth: getAuth(app), db: getFirestore(app) };
}

function credentialsToOptions(json: string) {
  const { project_id, client_email, private_key } = JSON.parse(json);
  if (project_id !== projectId || typeof client_email !== "string" || typeof private_key !== "string") {
    throw new Error("Invalid A-Genda Firebase Admin configuration");
  }
  return { projectId, clientEmail: client_email, privateKey: private_key };
}
