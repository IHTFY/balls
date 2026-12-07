import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';

export default defineConfig(
	{
		ignores: ['dist/**', 'node_modules/**', 'test-results/**', 'playwright-report/**', '.local/**']
	},
	js.configs.recommended,
	...ts.configs.strictTypeChecked,
	...svelte.configs.recommended,
	/** @type {import('eslint/config').Config} */ (sonarjs.configs?.recommended),
	prettier,
	...svelte.configs.prettier,
	{
		languageOptions: {
			globals: { ...globals.browser, ...globals.node },
			parserOptions: {
				projectService: {
					defaultProject: 'jsconfig.json'
				},
				tsconfigRootDir: import.meta.dirname
			}
		},
		rules: {
			'@typescript-eslint/switch-exhaustiveness-check': [
				'error',
				{ allowDefaultCaseForExhaustiveSwitch: false, requireDefaultForNonUnion: true }
			],
			'@typescript-eslint/consistent-type-assertions': [
				'error',
				{ assertionStyle: 'as', objectLiteralTypeAssertions: 'never' }
			],
			complexity: ['error', 6],
			'max-depth': ['error', 2],
			'no-nested-ternary': 'error',
			'sonarjs/cognitive-complexity': ['error', 6]
		}
	},
	{
		files: ['**/*.svelte.js'],
		languageOptions: { parserOptions: { parser: ts.parser } }
	},
	{
		files: ['**/*.svelte'],
		...ts.configs.disableTypeChecked,
		rules: {
			// TypeScript ignores JSDoc types in .svelte files without lang="ts", so type-aware rules
			// see $props() and @type annotations as any; svelte-check covers types in .svelte files.
			...ts.configs.disableTypeChecked.rules,
			'@typescript-eslint/switch-exhaustiveness-check': 'off',
			// SonarJS flags Svelte 5 {@render snippet()} calls as using a void return value.
			'sonarjs/no-use-of-empty-return-value': 'off',
			// SonarJS does not see template bind:this assignments and flags bound elements as null.
			'sonarjs/null-dereference': 'off'
		}
	},
	{
		files: ['src/lib/ui/Board.svelte'],
		rules: {
			// SonarJS does not see template bind:this={tubeEls[i]} assignments populating tubeEls.
			'sonarjs/no-empty-collection': 'off'
		}
	},
	{
		files: ['src/service-worker.js'],
		languageOptions: { globals: globals.serviceworker },
		rules: {
			// ASSETS and AUDIO are build-time placeholders filled by vite.config.js.
			'sonarjs/no-empty-collection': 'off'
		}
	},
	{
		files: ['tests/**/*.js'],
		rules: {
			'@typescript-eslint/no-non-null-assertion': 'off'
		}
	},
	// eslint-disable-next-line sonarjs/todo-tag -- placeholder until the tracking issue number is filled in
	// TODO(strict-lint issue): existing violators, listed by file with only the rules each breaks.
	{
		files: ['playwright.config.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['scripts/generate-icons.mjs'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/App.svelte'],
		rules: {
			'@typescript-eslint/no-unused-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/ads.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/no-alphabetical-sort': 'off'
		}
	},
	{
		files: ['src/lib/fx/audio.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off'
		}
	},
	{
		files: ['src/lib/fx/haptics.js'],
		rules: {
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/fx/particles.js'],
		rules: {
			complexity: 'off',
			'max-depth': 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/fx/pitch.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/lib/game/format.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/lib/game/generator.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/different-types-comparison': 'off'
		}
	},
	{
		files: ['src/lib/game/layout.js'],
		rules: {
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/levels.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/profile.js'],
		rules: {
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/game/rules.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unnecessary-type-conversion': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/scoring.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/snapshot.js'],
		rules: {
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/solver.js'],
		rules: {
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-alphabetical-sort': 'off'
		}
	},
	{
		files: ['src/lib/puzzles.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/lib/state/ads.svelte.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-meaningless-void-operator': 'off',
			'sonarjs/void-use': 'off'
		}
	},
	{
		files: ['src/lib/state/game.svelte.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/state/install.svelte.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/lib/state/profile.svelte.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'max-depth': 'off'
		}
	},
	{
		files: ['src/lib/state/session.svelte.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/state/toasts.svelte.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off'
		}
	},
	{
		files: ['src/lib/state/updates.svelte.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/use-unknown-in-catch-callback-variable': 'off'
		}
	},
	{
		files: ['src/lib/ui/Ambience.svelte'],
		rules: {
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/ui/Board.svelte'],
		rules: {
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/ui/HowTo.svelte'],
		rules: {
			'sonarjs/no-nested-assignment': 'off'
		}
	},
	{
		files: ['src/lib/ui/launch.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/lib/ui/Modal.svelte'],
		rules: {
			complexity: 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-conditional': 'off',
			'sonarjs/no-unenclosed-multiline-block': 'off'
		}
	},
	{
		files: ['src/lib/ui/Play.svelte'],
		rules: {
			complexity: 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/concise-regex': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/ui/PlayAd.svelte'],
		rules: {
			complexity: 'off'
		}
	},
	{
		files: ['src/lib/ui/Results.svelte'],
		rules: {
			'no-nested-ternary': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/ui/Settings.svelte'],
		rules: {
			'no-nested-ternary': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/worker.js'],
		rules: {
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/service-worker.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['tests/ads.test.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/require-await': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'max-depth': 'off'
		}
	},
	{
		files: ['tests/browser/ads.spec.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off'
		}
	},
	{
		files: ['tests/browser/game.spec.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off',
			'sonarjs/prefer-regexp-exec': 'off'
		}
	},
	{
		files: ['tests/browser/helpers.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off'
		}
	},
	{
		files: ['tests/browser/launch.spec.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/unbound-method': 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off'
		}
	},
	{
		files: ['tests/browser/loading-input.spec.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/unbound-method': 'off'
		}
	},
	{
		files: ['tests/browser/profile.spec.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off'
		}
	},
	{
		files: ['tests/browser/pwa.spec.js'],
		rules: {
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'sonarjs/no-alphabetical-sort': 'off',
			'sonarjs/prefer-regexp-exec': 'off',
			'sonarjs/prefer-specific-assertions': 'off'
		}
	},
	{
		files: ['tests/browser/time.spec.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off'
		}
	},
	{
		files: ['tests/csp.test.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'sonarjs/prefer-regexp-exec': 'off'
		}
	},
	{
		files: ['tests/helpers/runes-loader.js'],
		rules: {
			'@typescript-eslint/no-base-to-string': 'off',
			'@typescript-eslint/no-unnecessary-type-conversion': 'off'
		}
	},
	{
		files: ['tests/layout.test.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['tests/logic.test.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['tests/particles.test.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'max-depth': 'off'
		}
	},
	{
		files: ['tests/profile.test.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['tests/session.test.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/no-nested-assignment': 'off'
		}
	},
	{
		files: ['tests/sound.test.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'max-depth': 'off'
		}
	},
	{
		files: ['tests/storage-reset.test.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off'
		}
	},
	{
		files: ['tests/storage.test.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/unbound-method': 'off'
		}
	},
	{
		files: ['vite.config.js'],
		rules: {
			'sonarjs/no-alphabetical-sort': 'off'
		}
	}
);
