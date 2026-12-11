import { lookOf } from '../test-support/heading-anchor-page.mjs';
import { removedLook } from '../test-support/heading-anchor-removed.mjs';

removedLook(...lookOf(import.meta.url));
