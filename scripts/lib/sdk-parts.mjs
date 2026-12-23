// Registers the BarkUI parts the editor uses, for a host with a bundler (@agility/editor/parts). BarkUI has the look of
// a part and names what registers it in its part.json. A bundler needs those names in a file, so here they are, and
// test/sdk-parts.test.mjs holds them to BarkUI's own lists. This and sdk-parts.css alone may name UI SDK (no-ui-sdk).
import '@ui-sdk/web/button';
import '@ui-sdk/web/segmented-control';
import '@ui-sdk/web/field';
import '@ui-sdk/web/select';
import '@ui-sdk/web/toolbar';
import '@ui-sdk/web/toggle';
import '@ui-sdk/web/input';
import '@ui-sdk/web/textarea';
import '@ui-sdk/web/popover';
import '@ui-sdk/web/checkbox';
import '@ui-sdk/web/dialog';
