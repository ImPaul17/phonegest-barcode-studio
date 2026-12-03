export interface Settings {
  layout: 'compact' | 'comfortable' | 'large';
  startNumber: number;
  showNumbers: boolean;
  showCheckboxes: boolean;
  showDates: boolean;
  showText: boolean;
  documentTitle: string;
  filenameTemplate: string;
}
export type Theme = 'light' | 'dark' | 'system';
export interface Project { codes: string[]; dates?: string[]; settings: Settings }
export interface Session extends Project { theme: Theme; input?: string }
export interface FileResult { canceled: boolean; path?: string; count?: number; project?: Project; message?: string }
export interface ImageExportOptions { format: 'zip' | 'folder' }
export interface InstallationInfo { installed: boolean; path: string; canChangeLocation: boolean; reason?: string }
export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error' | 'unsupported';
  currentVersion: string;
  currentDisplayVersion?: string;
  availableVersion?: string;
  availableDisplayVersion?: string;
  progress?: number;
  message?: string;
  canAutoUpdate: boolean;
  releaseUrl: string;
  lastCheckedAt?: string;
}
export interface DesktopApi {
  getAppInfo(): Promise<{version: string; displayVersion?: string; platform: string; logoDataUrl: string; author?: string}>;
  loadSession(): Promise<Session | null>;
  saveSession(session: Session): Promise<boolean>;
  exportPdf(project: Project): Promise<FileResult>;
  print(project: Project): Promise<FileResult>;
  exportImages(project: Project, options?: ImageExportOptions): Promise<FileResult>;
  saveProject(project: Project): Promise<FileResult>;
  openProject(): Promise<FileResult>;
  readClipboard(): Promise<string>;
  getUpdateState?(): Promise<UpdateState>;
  checkForUpdates?(): Promise<UpdateState>;
  downloadUpdate?(): Promise<UpdateState>;
  installUpdate?(): Promise<void>;
  onUpdateState?(callback: (state: UpdateState) => void): () => void;
  openReleasePage?(): Promise<void>;
  getInstallationInfo?(): Promise<InstallationInfo>;
  changeInstallationLocation?(): Promise<void>;
}
declare global { interface Window { phonegest?: DesktopApi } }
