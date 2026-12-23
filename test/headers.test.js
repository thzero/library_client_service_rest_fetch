import { describe, expect, it, vi } from 'vitest';

import FetchRestCommunicationService from '../index.js';

const create = async (opts) => {
	const service = new FetchRestCommunicationService();
	service._logger = { debug() {}, error() {}, exception() {} };
	service._config = { getBackend: () => ({ baseUrl: 'http://api/' }) };
	service._addTokenHeader = async () => 'token';
	const fetch = vi.fn(async () => ({ status: 200, json: async () => ({ success: true }) }));
	vi.stubGlobal('fetch', fetch);
	try {
		const instance = await service._create('cid', 'backend', opts);
		await instance.get('x');
		return fetch.mock.calls[0][1].headers;
	}
	finally {
		vi.unstubAllGlobals();
	}
};

describe('FetchRestCommunicationService headers', () => {
	it('sends a caller\'s headers with the defaults', async () => {
		const headers = await create({ headers: { 'x-extra': 'yes' } });

		// merged into opts and never sent
		expect(headers['x-extra']).toBe('yes');
		expect(headers['correlation-id']).toBe('cid');
		expect(headers.authorization).toContain('token');
	});

	it('sends the accept and content types by default', async () => {
		const headers = await create();

		expect(headers.Accept ?? headers.accept).toBeDefined();
		expect(headers['Content-Type'] ?? headers['content-type']).toBeDefined();
	});

	it('leaves them out when asked to', async () => {
		const headers = await create({ ignoreAcceptType: true, ignoreContentType: true });

		expect(headers.Accept ?? headers.accept).toBeUndefined();
		expect(headers['Content-Type'] ?? headers['content-type']).toBeUndefined();
	});
});

const request = async (backend, opts) => {
	const service = new FetchRestCommunicationService();
	service._logger = { debug() {}, error() {}, exception() {} };
	service._config = { getBackend: () => backend };
	service._addTokenHeader = async () => 'token';
	const fetch = vi.fn(async () => ({ status: 200, json: async () => ({ success: true }) }));
	const timeout = vi.spyOn(AbortSignal, 'timeout');
	vi.stubGlobal('fetch', fetch);
	try {
		const instance = await service._create('cid', 'backend', opts);
		await instance.get('x');
		return { url: fetch.mock.calls[0][0], init: fetch.mock.calls[0][1], timeout: timeout.mock.calls[0][0] };
	}
	finally {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	}
};

describe('FetchRestCommunicationService request', () => {
	it('aborts after 30 seconds by default', async () => {
		const { init, timeout } = await request({ baseUrl: 'http://api/' });

		expect(timeout).toBe(30000);
		expect(init.signal).toBeInstanceOf(AbortSignal);
		expect(init.validateStatus).toBeUndefined();
	});

	it('honors the configured timeout', async () => {
		const { timeout } = await request({ baseUrl: 'http://api/', timeout: 5 });

		expect(timeout).toBe(5);
	});

	it('encodes replacements', async () => {
		const { url } = await request({ baseUrl: 'http://api/{tenant}/' }, { replacements: { tenant: 'a/b@c?d#e' } });

		expect(url).toBe('http://api/a%2Fb%40c%3Fd%23e/x');
	});

	it('throws on a missing replacement', async () => {
		await expect(request({ baseUrl: 'http://api/{tenant}/' }, { replacements: {} })).rejects.toThrow('tenant');
	});
});
