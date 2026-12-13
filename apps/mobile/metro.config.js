const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Monitora o monorepositório inteiro para hot-reload de @kartlink/core (packages/core)
config.watchFolders = [monorepoRoot];

// Resolve dependências tanto no workspace do app quanto no root do monorepositório
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

config.resolver.disableHierarchicalLookup = false;

module.exports = config;
