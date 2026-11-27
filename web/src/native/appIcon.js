// Farbe des Icons der Android-App (android/.../AppIconPlugin.java)
import { registerPlugin } from '@capacitor/core';

const AppIcon = registerPlugin('AppIcon');

export const getAppIcon = () => AppIcon.get().then((result) => result.id);
export const setAppIcon = (id) => AppIcon.set({ id });
