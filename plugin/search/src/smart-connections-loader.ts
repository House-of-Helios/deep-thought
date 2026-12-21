import * as fs from 'fs';
import * as path from 'path';
import type { SmartSource, SmartEnvConfig } from './types.ts';

const DEFAULT_CONFIG = {
  smart_sources: {
    embed_model: { adapter: 'transformers', transformers: { model_key: 'TaylorAI/bge-micro-v2' } },
    file_exclusions: 'Untitled',
    folder_exclusions: '_Claude,_Past,.obsidian,.smart-env,.git',
  },
} as unknown as SmartEnvConfig;

export class SmartConnectionsLoader {
  private vaultPath: string;
  private smartEnvPath: string;
  private config: SmartEnvConfig | null = null;
  private sources: Map<string, SmartSource> = new Map();
  private base: Map<string, SmartSource> = new Map();

  constructor(vaultPath: string) {
    this.vaultPath = vaultPath;
    this.smartEnvPath = path.join(vaultPath, '.smart-env');
  }

  async initialize(): Promise<void> {
    await this.loadConfig();

    await this.loadSources();
    this.base = new Map(this.sources);
  }

  getBase(): Map<string, SmartSource> {
    return this.base;
  }

  setSources(sources: Map<string, SmartSource>): void {
    this.sources = sources;
  }

  getVaultPath(): string {
    return this.vaultPath;
  }

  private async loadConfig(): Promise<void> {
    const configPath = path.join(this.smartEnvPath, 'smart_env.json');

    if (!fs.existsSync(configPath)) {
      this.config = DEFAULT_CONFIG;
      return;
    }

    const configData = fs.readFileSync(configPath, 'utf-8');
    this.config = JSON.parse(configData);
  }

  private async loadSources(): Promise<void> {
    const multiPath = path.join(this.smartEnvPath, 'multi');

    if (!fs.existsSync(multiPath)) return;

    const files = fs.readdirSync(multiPath);
    const ajsonFiles = files.filter(f => f.endsWith('.ajson'));

    console.error(`Loading ${ajsonFiles.length} source files...`);

    for (const file of ajsonFiles) {
      try {
        const filePath = path.join(multiPath, file);
        const content = fs.readFileSync(filePath, 'utf-8');

        const lines = content.trim().split('\n');

        for (const line of lines) {
          if (!line.trim()) continue;

          try {
            const cleanedLine = line.replace(/,\s*$/, '');
            const obj = JSON.parse(`{${cleanedLine}}`);

            for (const key of Object.keys(obj)) {
              if (key.startsWith('smart_sources:')) {
                const sourceData: SmartSource = obj[key];
                if (sourceData && sourceData.path) {
                  this.sources.set(sourceData.path, sourceData);
                }
              }
            }
          } catch (parseError) {
            console.error(`Parse error in ${file}:`, parseError);
          }
        }
      } catch (error) {
        console.error(`Error loading ${file}:`, error);
      }
    }

    console.error(`Loaded ${this.sources.size} sources successfully`);
  }

  getSources(): Map<string, SmartSource> {
    return this.sources;
  }

  getSource(notePath: string): SmartSource | undefined {
    return this.sources.get(notePath);
  }

  getConfig(): SmartEnvConfig | null {
    return this.config;
  }

  getEmbeddingModelKey(): string {
    if (!this.config) {
      throw new Error('Configuration not loaded');
    }

    const embedModel = this.config.smart_sources.embed_model;
    const adapter = embedModel.adapter;

    if (adapter && embedModel[adapter] && typeof embedModel[adapter] === 'object') {
      const adapterConfig = embedModel[adapter] as any;
      if (adapterConfig.model_key) {
        return adapterConfig.model_key;
      }
    }

    const modelKeys = Object.keys(embedModel).filter(k => k !== 'adapter' && typeof embedModel[k] === 'object');

    if (modelKeys.length === 0) {
      throw new Error('No embedding model found in configuration');
    }

    return modelKeys[0];
  }

  getVaultPath(): string {
    return this.vaultPath;
  }

  readNoteContent(notePath: string): string {
    const vaultReal = fs.realpathSync(this.vaultPath);
    const candidate = path.resolve(vaultReal, notePath);
    if (!fs.existsSync(candidate)) {
      throw new Error(`Note not found: ${notePath}`);
    }
    const real = fs.realpathSync(candidate);
    if (!real.startsWith(vaultReal + path.sep) || !real.endsWith('.md')) {
      throw new Error(`Not a note in the vault: ${notePath}`);
    }
    return fs.readFileSync(real, 'utf-8');
  }

  extractBlockContent(notePath: string, blockHeading: string): string {
    const content = this.readNoteContent(notePath);
    const source = this.getSource(notePath);

    if (!source || !source.blocks[blockHeading]) {
      return '';
    }

    const [startLine, endLine] = source.blocks[blockHeading];
    const lines = content.split('\n');

    return lines.slice(startLine - 1, endLine).join('\n');
  }
}
