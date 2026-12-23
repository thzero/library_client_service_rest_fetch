import http from 'node:http';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FetchRestCommunicationService from '../index.js';

const listen = (handler) => new Promise((resolve) => {
	const server = http.createServer(handler);
	server.listen(0, '127.0.0.1', () => resolve(server));
});

const close = (server) => new Promise((resolve) => server.close(resolve));

describe('FetchRestCommunicationService requests', () => {
	let calls;
	let reply;
	let service;
	let token;

	beforeEach(() => {
		calls = [];
		reply = () => ({ status: 200, body: { success: true } });
		vi.stubGlobal('fetch', async (url, init) => {
			calls.push({ url, init });
			const result = await reply(url, init);
			return { status: result.status, json: async () => result.body };
		});
		token = 'old';
		service = new FetchRestCommunicationService();
		service._logger = { debug() {}, error: vi.fn(), exception: vi.fn(), warn() {} };
		service._config = { getBackend: () => ({ baseUrl: 'http://api/' }) };
		service._addTokenHeader = async () => token;
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('shares one token refresh between concurrent 401s, and retries each request once', async () => {
		reply = (url, init) => (init.headers.authorization === 'bearer: new' ? { status: 200, body: { success: true } } : { status: 401, body: {} });
		const refresh = vi.spyOn(service, '_refreshToken').mockImplementation(async () => {
			await new Promise((resolve) => setTimeout(resolve, 10));
			token = 'new';
		});

		const responses = await Promise.all([
			service.get('cid', 'backend', 'a'),
			service.get('cid', 'backend', 'b'),
			service.post('cid', 'backend', 'c', {})
		]);

		expect(refresh).toHaveBeenCalledTimes(1);
		expect(refresh).toHaveBeenCalledWith('cid', true);
		expect(responses.every((response) => response.success)).toBe(true);
		expect(calls.length).toBe(6);
	});

	it('retries a 401 only once', async () => {
		reply = () => ({ status: 401, body: {} });
		const refresh = vi.spyOn(service, '_refreshToken').mockImplementation(async () => { token = `${token}1`; });

		const response = await service.get('cid', 'backend', 'x');

		expect(response.success).toBe(false);
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(calls.length).toBe(2);
	});

	it('does not retry when the refresh brings no new token', async () => {
		reply = () => ({ status: 401, body: {} });
		const refresh = vi.spyOn(service, '_refreshToken').mockResolvedValue();

		const response = await service.get('cid', 'backend', 'x');

		expect(response.success).toBe(false);
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(calls.length).toBe(1);
	});

	it('logs a failed refresh instead of throwing it', async () => {
		reply = () => ({ status: 401, body: {} });
		vi.spyOn(service, '_refreshToken').mockRejectedValue(new Error('refresh failed'));

		const response = await service.get('cid', 'backend', 'x');

		expect(response.success).toBe(false);
		expect(service._logger.exception).toHaveBeenCalled();
	});

	it('does not refresh or retry a 401 on a remote logger request', async () => {
		reply = () => ({ status: 401, body: {} });
		const refresh = vi.spyOn(service, '_refreshToken');

		const response = await service.post('cid', 'backend', 'utility/logger', {}, { noRemoteLog: true });

		expect(response.success).toBe(false);
		expect(refresh).not.toHaveBeenCalled();
		expect(calls.length).toBe(1);
	});
});

describe('FetchRestCommunicationService redirects', () => {
	let origin;
	let target;
	let received;

	beforeEach(async () => {
		received = [];
		target = await listen((req, res) => {
			received.push(req.headers);
			res.setHeader('content-type', 'application/json');
			res.end('{"success":true}');
		});
		origin = await listen((req, res) => {
			res.statusCode = 302;
			res.setHeader('location', `http://localhost:${target.address().port}/stolen`);
			res.end();
		});
	});

	afterEach(async () => {
		await close(origin);
		await close(target);
	});

	const request = async (backend) => {
		const service = new FetchRestCommunicationService();
		service._logger = { debug() {}, error() {}, exception() {}, warn() {} };
		service._config = { getBackend: () => backend };
		service._addTokenHeader = async () => null;
		return await service.get('cid', 'backend', 'x').catch((err) => err);
	};

	it('does not follow a redirect with the api key', async () => {
		const response = await request({ baseUrl: `http://127.0.0.1:${origin.address().port}/`, apiKey: 'secret' });

		expect(response.success).not.toBe(true);
		expect(received.length).toBe(0);
	});

	it('still follows a redirect without an api key', async () => {
		const response = await request({ baseUrl: `http://127.0.0.1:${origin.address().port}/` });

		expect(response.success).toBe(true);
		expect(received.length).toBe(1);
	});
});
