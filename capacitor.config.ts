interface LocalCapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  [key: string]: unknown;
}

const config: LocalCapacitorConfig = {
  appId: 'com.abdullah.polyglot',
  appName: 'PolyGlot Alpha',
  webDir: 'dist',
};

export default config;
