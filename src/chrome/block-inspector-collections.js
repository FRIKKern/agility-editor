// The blocks whose panel is made anew from what is in them: a list's items and a form's fields.
import { createFormInspector } from './form-inspector.js';
import { createListInspector } from './list-inspector.js';

export const COLLECTIONS = { list: createListInspector, form: createFormInspector };
