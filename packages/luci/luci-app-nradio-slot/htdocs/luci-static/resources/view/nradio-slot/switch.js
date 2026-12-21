'use strict';
'require view';
'require rpc';
'require ui';

var callStatus = rpc.declare({
	object: 'luci.nradio-slot',
	method: 'status',
	expect: { '': {} }
});

var callSwitchToA = rpc.declare({
	object: 'luci.nradio-slot',
	method: 'switch_to_a',
	expect: { '': {} }
});

function slotText(bootSystem) {
	if (bootSystem === '1')
		return _('B 槽（当前 ImmortalWrt）');
	if (bootSystem === '0')
		return _('A 槽（原厂 NRadioOS）');
	return _('未知');
}

function existsText(v) {
	return v ? _('存在') : _('缺失');
}

return view.extend({
	load: function() {
		function fetchStatus(retries) {
			return callStatus().then(function(status) {
				if (status && (status.boot_system === '0' || status.boot_system === '1'))
					return status;
				if (retries > 0)
					return new Promise(function(resolve) { window.setTimeout(resolve, 700); })
						.then(function() { return fetchStatus(retries - 1); });
				return status;
			});
		}
		return fetchStatus(2).catch(function(err) {
			return {
				env_ready: false,
				boot_system: null,
				a_kernel: false,
				a_rootfs: false,
				a_slot_available: false,
				root_partlabel: null,
				_error: (err && err.message) ? err.message : String(err)
			};
		});
	},

	render: function(status) {
		status = status || {};

		var bootSystem = status.boot_system;
		if (bootSystem !== '0' && bootSystem !== '1')
			bootSystem = null;

		var envReady = status.env_ready === true;
		var aKernel = status.a_kernel === true;
		var aRootfs = status.a_rootfs === true;
		var aSlotAvailable = status.a_slot_available === true && aKernel && aRootfs;
		var rootPartlabel = status.root_partlabel || null;
		var bootReadFailed = (bootSystem === null);

		var warnings = [];
		if (status._error)
			warnings.push(E('div', { 'class': 'alert-message error' },
				_('读取状态失败：%s').format(status._error)));
		if (!envReady)
			warnings.push(E('div', { 'class': 'alert-message error' },
				_('U-Boot 环境工具不可用：需要可读的 /etc/fw_env.config，以及可执行的 /usr/sbin/fw_printenv 和 /usr/sbin/fw_setenv。')));
		if (bootReadFailed)
			warnings.push(E('div', { 'class': 'alert-message error' },
				_('无法读取 U-Boot 变量 boot_system（仅接受 0 或 1）。')));
		if (!aSlotAvailable)
			warnings.push(E('div', { 'class': 'alert-message error' },
				_('A 槽分区不完整：需要 /dev/mmcblk0p6（kernel）与 /dev/mmcblk0p7（rootfs）同时存在。')));

		var canSwitch = envReady && !bootReadFailed && aSlotAvailable && !status._error;

		var rows = [
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left', 'width': '38%' }, _('当前启动槽')),
				E('td', { 'class': 'td left' }, slotText(bootSystem))
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, _('boot_system 值')),
				E('td', { 'class': 'td left' }, bootReadFailed ? _('读取失败 / 无效值') : bootSystem)
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, _('当前根分区 PARTLABEL')),
				E('td', { 'class': 'td left' }, rootPartlabel || _('未知'))
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, _('A 槽 kernel (/dev/mmcblk0p6)')),
				E('td', { 'class': 'td left' }, existsText(aKernel))
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, _('A 槽 rootfs (/dev/mmcblk0p7)')),
				E('td', { 'class': 'td left' }, existsText(aRootfs))
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, _('U-Boot 环境就绪')),
				E('td', { 'class': 'td left' }, existsText(envReady))
			])
		];

		var switchButton = E('button', {
			'class': 'btn cbi-button cbi-button-negative important',
			'disabled': canSwitch ? null : 'disabled',
			'click': canSwitch ? ui.createHandlerFn(this, 'handleConfirm') : null
		}, _('切换到官方系统 (NRadioOS)'));

		return E('div', {}, [
			E('h2', {}, _('官方系统 (NRadioOS)')),
			E('p', {}, _('NRadio C8 采用 A/B 双槽：boot_system=1 启动 B 槽（当前 ImmortalWrt），boot_system=0 启动 A 槽（原厂 NRadioOS）。切换会写入 U-Boot 环境并重启设备。')),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('当前槽位与环境状态')),
				warnings.length ? E('div', {}, warnings) : '',
				E('p', {}, [
					E('button', {
						'class': 'btn',
						'click': function() { window.location.reload(true); }
					}, _('重新读取状态'))
				]),
				E('table', { 'class': 'table' }, [
					E('tbody', {}, rows)
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('切换到官方系统')),
				E('p', {}, _('点击下方按钮并确认后，将写入 fw_setenv boot_system 0，立即回读校验为 0 并执行 sync，然后延迟 2 秒重启进入 A 槽原厂 NRadioOS。任何一步失败都不会重启。')),
				E('p', { 'class': 'alert-message warning' },
					_('注意：进入 A 槽后本 LuCI（ImmortalWrt）将无法访问，Web 管理页面会变为原厂 NROS。')),
				switchButton
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('切回 B 槽（ImmortalWrt）的方法')),
				E('ol', {}, [
					E('li', {}, _('在原厂 NROS 页面中点击 Switch system（切换系统）。')),
					E('li', {}, [
						_('在原厂 NROS 的 SSH 中执行：'),
						E('pre', {}, '/usr/bin/ubenv -s boot_system -v 1 && reboot')
					]),
					E('li', {}, [
						_('通过串口（ttyS0 115200）进入 U-Boot 命令行执行：'),
						E('pre', {}, 'setenv boot_system 1; saveenv; reset')
					])
				]),
				E('div', { 'class': 'alert-message error' },
					_('警告：不要在 NROS 的升级页面点击 Flash，这会覆盖 B 槽（kernel_2nd / rootfs_2nd）中的 ImmortalWrt 固件。')),
				E('p', {}, _('风险提示：回到原厂 NROS 后，原厂固件可能改写或复用 p10（原 app_data）分区上的数据；切换前建议先备份当前配置。'))
			])
		]);
	},

	handleConfirm: function() {
		ui.showModal(_('确认切换到官方系统 (NRadioOS)'), [
			E('p', {}, _('此操作会写入 boot_system=0 并重启设备，进入 A 槽原厂 NRadioOS。当前 ImmortalWrt 管理页面将不可访问，确定继续吗？')),
			E('div', { 'class': 'right' }, [
				E('button', {
					'class': 'btn',
					'click': ui.hideModal
				}, _('取消')),
				' ',
				E('button', {
					'class': 'btn cbi-button cbi-button-negative important',
					'click': ui.createHandlerFn(this, 'handleSwitch')
				}, _('确认切换并重启'))
			])
		]);
	},

	handleSwitch: function() {
		ui.hideModal();
		return callSwitchToA().then(function(res) {
			res = res || {};
			if (res.ok !== true) {
				ui.addNotification(null, E('p',
					_('切换失败：%s').format(res.message || _('未知错误'))), 'error');
				return;
			}

			ui.showModal(_('正在切换到官方系统'), [
				E('p', { 'class': 'spinning' },
					_('%s。请等待设备重启完成，8 秒后将尝试刷新页面。').format(
						res.message || _('已设置 boot_system=0，设备将在 2 秒后重启进入 A 槽 NRadioOS'))),
				E('p', {}, _('若已进入原厂 NROS，本页面将无法访问，请改用 NROS 的 Web 管理地址。'))
			]);

			window.setTimeout(function() {
				window.location.reload();
			}, 8000);
		}).catch(function(err) {
			ui.addNotification(null, E('p',
				_('切换失败：%s').format((err && err.message) ? err.message : String(err))), 'error');
		});
	}
});
