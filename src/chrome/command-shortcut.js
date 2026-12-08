const ARIA_KEYS = new Map([
	['ctrl', 'Control'], ['esc', 'Escape'],
	['up', 'ArrowUp'], ['down', 'ArrowDown'], ['left', 'ArrowLeft'], ['right', 'ArrowRight'],
])
// Deflate data from https://www.w3.org/TR/uievents-key/.
const bytes = Uint8Array.from(atob(`
eNptVtty4jgQ/RV9QiCzH8Cd7ARC2QxTO2/CbkDBSC5JhvD3e1qSMZCpAumcduvWN2mwyd503Xgx2GQrcyErBkVBNfheKi0GVTWS
ulSl9OTA6oPUzYmsK
kA8/2dW1gcxqOv8onwBZK25jM1FR/ROOx9RpvaHBH/VYuA9NJpSmaGspC4oKt4Jkn6UODc0xvk474Nobfb7ip6EvAALprIkO7VG+zuekbSR5g120+hyYU
pa0ldSWlvaVtQtFXk75cZUMED3NfJF4+meQ3soi6OrZUFiaPkompwLwzrKWjCHI8vKLZ7Ks7GK7d0KjL1IW7Z0bk7U4ox2ltyhpTmOVnTMm1qMZFWhgc9
k6qamaBwwbMxfavdusPgIntVUhR0mjO2NKjbWqDKOYltigFdGJ7OPYLkYPyNTGTt9yahMsDezRDqR/n9UVeaS2OuwaijhH1C7JvwPb5yHnOqwIPwGryxI
NwFbU3F/JsvL1RiFA0OE1cebTIxJlmgqgivG6oSjonN1Ja/5RdZiolwjJp9UeDHRJf+DaSZYw4qJlY4mZicmrpA1ickXzzz5ooIdO/lSXrRuCSZ5eaS9R
9p/pK83mlGBNV+eeO+J9594Nx4etfTySHuPtP9IMVZpWXGEMyrFVOMXPD4zIepmJgTUDJlQT5V1PsJ32aKQGQGtLJ2VQfDMGoX5Qstfx/IaSavAgrnU+y
YuDPgpW3SUx0bM4StHfm7MEbiqxVxtyWpUGSAr91LLG/gpvTwGAe9zfq3hrze9M2gchwI6L7XPiF0t/m3atX5iTAs+VUJpqp907fVC2xd80mVz2nI2lUp
WEDS6OKCkVaqQHOy976J+EiGGSJfIkUQRprLwLtGFVO10C557hR1Sq7tonCoeJKuD0ZRwXnD65PJ8+5rXlq12IPJJ8pu2KdU7AXK8JcaWK2sKFBoDBaWP
aJyHaG9ZSZ0pZBiKY4iHd7P/2O0E77mtOIzZrteAcpwUAKXBBmuGI8EmLqFYLDmmAo9VI8ApTHybkwUhuqJJZNNqsS06dPcBaWDakRldOIwDzo+q5hju5
mXJw0K5p2cVSJ5UUCYDWps6FJtI+CQh9jt6S4AFeSkWqrCmZp+latgJ7m6JZ2G4Kp6FKLVsUi68exJLeVZ75MKbvsGwkZZ8NB2+bWlJF8Fat/s6sFshii
U9yH4hYBAFO4UtL41uS+rSeLVL4S2QECEoPvSYTphRfNQo5iu5j4digD2vpLJK79E7rBc9tlJ6FXUAFuYcJclCDHkce5qbvCYqo3bLMkJh6Chrh3dJaDl
A2xN3B11hEz62MW1EinvuEZ4ZNM0pbSEr3s1lKD3K/lXEyAoLBQujAhiR7YbXGk8JkZmT/FQiXw/jHQcQ98JpKfJC6mRWl+aOq9+eE6CmqoIdcZ3wzZOT
9zCYE/lB4b2TA1fUHSQ3O98LbT+0r6H9IXiDXFysxSRwD+dxEoadtcvXuGVHB+L1UKmSMdqPKJLl9iryZuuVZ0HDlTS/nra4V2MXtrre4Pc6Dim+3gy4Q
mg5kngDMeUkH5MrrArvgL+IFuorePSvX+DO9SaVHReSbb0ZoyrnZM+q4BWiqVMfngIaur1vkv6DxCHGe98kN535ePHWuycPX17vyY+WbGYDHhJrWXyKgC
7JX4xlK8U7A+8HxNF6EwNjvckkPyxvp8nh1gqueMDD/J6NHljy1nqzJnjbeYsbaYAb3OwfZWO1Vx6XFYSKnzpruRXr8PjBNn8h3tHgRtac03iTbYDNLTA
3Brsb8133Wx45kX/z7fCH4uWc+vau/mPMCZWIOy483MdN/g+hxoCx`), (ch) => ch.charCodeAt(0))
const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
for (const key of (await new Response(stream).text()).split(' ')) ARIA_KEYS.set(key.toLowerCase(), key)

export function ariaShortcut(shortcut, chord) {
	if (!shortcut) return ''
	const raw = typeof chord === 'string' ? chord.split('+').pop().trim() : ''
	const custom = /[A-Z]/.test(raw) && raw.toLowerCase()
	return shortcut.split('+').map((key) =>
		ARIA_KEYS.get(key) ?? (custom === key ? raw : key[0].toUpperCase() + key.slice(1))).join('+')
}
