const {getDefaultConfig} = require('expo/metro-config');

// `nexus-lite` lives inside a larger repository; keep Metro's watch scope on the
// app directory so it does not crawl the Go tree above it.
const config = getDefaultConfig(__dirname);
config.watchFolders = [__dirname];

module.exports = config;
