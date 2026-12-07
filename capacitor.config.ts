import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.dodolaifaboru.schoolportal',
  appName: 'Dodola Ifa Boru School Portal',
  webDir: 'public',
  server: {
    url: 'https://dodolaifaboruspecialboardingschoolportal.vercel.app',
    cleartext: false,
    androidScheme: 'https'
  },
  loggingBehavior: 'none'
};

export default config;
