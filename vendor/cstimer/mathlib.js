// From src/js/lib/mathlib.js of csTimer, GPLv3. Only the parts that the solvers here use.
var fact = [1];
for (var i = 0; i < 32; ++i) {
	fact[i + 1] = fact[i] * (i + 1);
}

function circle(arr) {
	var length = arguments.length - 1,
		temp = arr[arguments[length]];
	for (var i = length; i > 1; i--) {
		arr[arguments[i]] = arr[arguments[i - 1]];
	}
	arr[arguments[1]] = temp;
	return circle;
}

function setNPerm(arr, idx, n, even) {
	var prt = 0;
	if (even < 0) {
		idx <<= 1;
	}
	if (n >= 16) {
		arr[n - 1] = 0;
		for (var i = n - 2; i >= 0; i--) {
			arr[i] = idx % (n - i);
			prt ^= arr[i];
			idx = ~~(idx / (n - i));
			for (var j = i + 1; j < n; j++) {
				arr[j] >= arr[i] && arr[j]++;
			}
		}
		if (even < 0 && (prt & 1) != 0) {
			var tmp = arr[n - 1];
			arr[n - 1] = arr[n - 2];
			arr[n - 2] = tmp;
		}
		return arr;
	}
	var vall = 0x76543210;
	var valh = 0xfedcba98;
	for (var i = 0; i < n - 1; i++) {
		var p = fact[n - 1 - i];
		var v = idx / p;
		idx = idx % p;
		prt ^= v;
		v <<= 2;
		if (v >= 32) {
			v = v - 32;
			arr[i] = valh >> v & 0xf;
			var m = (1 << v) - 1;
			valh = (valh & m) + ((valh >> 4) & ~m);
		} else {
			arr[i] = vall >> v & 0xf;
			var m = (1 << v) - 1;
			vall = (vall & m) + ((vall >>> 4) & ~m) + (valh << 28);
			valh = valh >> 4;
		}
	}
	if (even < 0 && (prt & 1) != 0) {
		arr[n - 1] = arr[n - 2];
		arr[n - 2] = vall & 0xf;
	} else {
		arr[n - 1] = vall & 0xf;
	}
	return arr;
}

function getNPerm(arr, n, even) {
	n = n || arr.length;
	var idx = 0;
	if (n >= 16) {
		for (var i = 0; i < n - 1; i++) {
			idx *= n - i;
			for (var j = i + 1; j < n; j++) {
				arr[j] < arr[i] && idx++;
			}
		}
		return even < 0 ? (idx >> 1) : idx;
	}
	var vall = 0x76543210;
	var valh = 0xfedcba98;
	for (var i = 0; i < n - 1; i++) {
		var v = arr[i] << 2;
		idx *= n - i;
		if (v >= 32) {
			idx += (valh >> (v - 32)) & 0xf;
			valh -= 0x11111110 << (v - 32);
		} else {
			idx += (vall >> v) & 0xf;
			valh -= 0x11111111;
			vall -= 0x11111110 << v;
		}
	}
	return even < 0 ? (idx >> 1) : idx;
}

// Changed: draws from the browser's secure random source instead of csTimer's own generator.
function rn(n) {
	return ~~(crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 * n);
}

export { circle, getNPerm, rn, setNPerm };
