import { beforeEach, describe, expect, it, vi } from 'vitest';

import FetchRestCommunicationService from '../index.js';

describe('FetchRestCommunicationService._validate', () => {
	let service;

	beforeEach(() => {
		service = new FetchRestCommunicationService();
		service._logger = { debug() {}, error() {}, exception: vi.fn() };
	});

	it('returns the body of a 200', async () => {
		const body = { success: true, results: { a: 1 } };

		expect(await service._validate('cid', { status: 200, json: async () => body })).toEqual(body);
	});

	it('fails a 401', async () => {
		const response = await service._validate('cid', { status: 401 });

		expect(response.success).toBe(false);
	});

	it('does not refresh on other failures', async () => {
		const spy = vi.spyOn(service, '_refreshToken');

		await service._validate('cid', { status: 500 });

		expect(spy).not.toHaveBeenCalled();
	});

	it('keeps the message the server refused with', async () => {
		vi.spyOn(service, '_refreshToken').mockImplementation(async () => {});

		const response = await service._validate('cid', { status: 401, json: async () => ({ success: false, message: 'Discord did not confirm the sign-in.', code: 'denied' }) });

		expect(response.success).toBe(false);
		expect(response.message).toBe('Discord did not confirm the sign-in.');
		// Nothing in errors: forms show those, and never showed anything for a refusal.
		expect(response.errors).toBeNull();
	});

	it('says what failed when the server sent no reason', async () => {
		const response = await service._validate('cid', { status: 500, json: async () => { throw new Error('not json'); } });

		expect(response.success).toBe(false);
		expect(response.message).toBe('Request failed (500).');
	});

	it.each([ 401, 500, 503 ])('does not log or refresh a %s on a remote logger request', async (status) => {
		service._logger = { debug() {}, error: vi.fn(), exception: vi.fn(), warn: vi.fn() };
		const refresh = vi.spyOn(service, '_refreshToken');

		const response = await service._validate('cid', { status, json: async () => ({ message: 'down' }) }, { noRemoteLog: true });

		expect(response.success).toBe(false);
		expect(response.message).toBe('down');
		expect(service._logger.error).not.toHaveBeenCalled();
		expect(service._logger.exception).not.toHaveBeenCalled();
		expect(refresh).not.toHaveBeenCalled();
	});

	it('passes the request options on to _validate', async () => {
		service._config = { getBackend: () => ({ baseUrl: 'https://example.com' }) };
		service._serviceAuth = { token: null };
		vi.stubGlobal('fetch', async () => ({ status: 500, json: async () => ({}) }));
		const validate = vi.spyOn(service, '_validate');

		await service.post('cid', 'backend', 'utility/logger', {}, { noRemoteLog: true });

		expect(validate.mock.calls[0][2]).toEqual({ noRemoteLog: true });
		vi.unstubAllGlobals();
	});
});
