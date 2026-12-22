#!/usr/bin/env node
/**
 * Generate an offline demo / reviewer key for CleanRead Pro.
 * Usage: node scripts/gen-key.mjs "reviewer-label"
 * These keys unlock Pro locally without a network call and are NOT sold to buyers.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const License = require('../src/lib/license.js');

const seed = process.argv[2] || 'cleanread-reviewer';
console.log(License.generateKey(seed));
