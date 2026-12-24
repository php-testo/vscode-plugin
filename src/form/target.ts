import type { FormSection } from './model/fields';

/**
 * Where the form opens: a named profile, or a folder's defaults by its URI (spec S11, criterion 11), scrolled to
 * [section] when one is given (criterion 23).
 */
export type FormTarget = ({ readonly profile: string } | { readonly folder: string }) & { readonly section?: FormSection };
