'use strict';
'require view';
'require rpc';
'require ui';

var callStatus = rpc.declare({
	object: 'luci.wtmodem',
	method: 'status',
	expect: { '': {} }
});

var callFanMode = rpc.declare({
	object: 'luci.wtmodem',
	method: 'fan_mode',
	params: ['mode'],
	expect: { '': {} }
});

var callFanSet = rpc.declare({
	object: 'luci.wtmodem',
	method: 'fan_set',
	params: ['pct'],
	expect: { '': {} }
});

var callLedAction = rpc.declare({
	object: 'luci.wtmodem',
	method: 'led_action',
	params: ['action'],
	expect: { '': {} }
});

var callLedSchedule = rpc.declare({
	object: 'luci.wtmodem',
	method: 'led_schedule',
	params: ['enabled', 'start', 'end', 'manual_hold'],
	expect: { '': {} }
});

var FAN_MODE_OPTIONS = [
	['smart', _('智能温控')],
	['auto', _('自动曲线')],
	['0', _('静音档 (50%)')],
	['1', _('低速档 (75%)')],
	['2', _('常规档 (90%)')],
	['3', _('狂躁档 (100%)')],
	['off', _('关闭供电')],
	['manual', _('手动固定（使用下方百分比）')]
];

var FAN_MODE_LABELS = {
	smart: _('智能温控'),
	auto: _('自动曲线'),
	'0': _('静音档 (50%)'),
	'1': _('低速档 (75%)'),
	'2': _('常规档 (90%)'),
	'3': _('狂躁档 (100%)'),
	off: _('关闭供电'),
	manual: _('手动固定')
};

var LED_MODE_LABELS = {
	auto: _('自动 (auto)'),
	manual: _('手动覆盖 (manual)'),
	'permanent-off': _('永久关闭 (permanent-off)')
};

var LED_ACTION_LABELS = {
	off: _('临时关灯'),
	on: _('临时开灯'),
	auto: _('恢复自动灯光'),
	'permanent-off': _('永久关闭灯光')
};

var FAN_MODE_RE = /^(100|[0-9]|[1-9][0-9])$/;

function splitLines(text) {
	return String(text || '').replace(/\r/g, '').split('\n');
}

function fanModeKey(control) {
	var s = String(control || '');
	if (s.indexOf('自动曲线') >= 0)
		return 'auto';
	if (s.indexOf('智能温控') >= 0)
		return 'smart';
	if (s.indexOf('手动固定') >= 0)
		return 'manual';
	if (s.indexOf('静音档') >= 0)
		return '0';
	if (s.indexOf('低速档') >= 0)
		return '1';
	if (s.indexOf('常规档') >= 0)
		return '2';
	if (s.indexOf('狂躁档') >= 0)
		return '3';
	if (s.indexOf('关闭') >= 0)
		return 'off';
	return null;
}

function parseFan(text) {
	var res = {
		driver: '',
		temp: '',
		pwm: '',
		fanPowerRaw: '',
		fanPower: null,
		control: '',
		modeKey: null,
		lastTick: '',
		target: '',
		manualDuty: null
	};
	var lines = splitLines(text);
	for (var i = 0; i < lines.length; i++) {
		var line = lines[i];
		var m;
		if ((m = line.match(/^mode\s*:\s*(.*)$/)))
			res.driver = m[1].trim();
		else if ((m = line.match(/^cpu temp\s*:\s*(.*)$/)))
			res.temp = m[1].trim();
		else if ((m = line.match(/^pwm duty\s*:\s*(.*)$/)))
			res.pwm = m[1].trim();
		else if ((m = line.match(/^fan power\s*:\s*(.*)$/)))
			res.fanPowerRaw = m[1].trim();
		else if ((m = line.match(/^control\s*:\s*(.*)$/)))
			res.control = m[1].trim();
		else if ((m = line.match(/^last tick\s*:\s*(.*)$/)))
			res.lastTick = m[1].trim();
		else if ((m = line.match(/^target duty\s*:\s*(.*)$/)))
			res.target = m[1].trim();
	}

	res.modeKey = fanModeKey(res.control);

	var power = res.fanPowerRaw.match(/gpio\s+([01])/);
	if (power)
		res.fanPower = power[1];

	if (res.modeKey === 'manual') {
		var duty = res.control.match(/(\d+)\s*%/);
		if (!duty)
			duty = res.target.match(/^(\d+)\s*%/);
		if (duty)
			res.manualDuty = duty[1];
	}

	return res;
}

function ledModeKey(mode) {
	var s = String(mode || '');
	if (s.indexOf('permanent-off') >= 0 || s.indexOf('永久关闭') >= 0)
		return 'permanent-off';
	if (s.indexOf('manual') >= 0 || s.indexOf('手动覆盖') >= 0)
		return 'manual';
	if (s.indexOf('auto') >= 0 || s.indexOf('按时段') >= 0)
		return 'auto';
	return null;
}

function parseLed(text) {
	var res = {
		schedule: '',
		service: '',
		enabled: true,
		offStart: '00:00',
		offEnd: '06:00',
		manualHold: '60',
		modeRaw: '',
		modeKey: null,
		state: '',
		leds: []
	};
	var lines = splitLines(text);
	for (var i = 0; i < lines.length; i++) {
		var line = lines[i];
		var m;
		if ((m = line.match(/^熄灯时段\s*:\s*(.*)$/))) {
			res.schedule = m[1].trim();
			var sm = res.schedule.match(/^([0-2]\d:[0-5]\d)\s*->\s*([0-2]\d:[0-5]\d)/);
			if (sm) {
				res.offStart = sm[1];
				res.offEnd = sm[2];
			}
		}
		else if ((m = line.match(/^服务开关\s*:\s*(.*)$/))) {
			res.service = m[1].trim();
			res.enabled = /^enabled\b/.test(res.service);
			var hm = res.service.match(/手动覆盖上限\s*(\d+)\s*分钟/);
			if (hm)
				res.manualHold = hm[1];
		}
		else if ((m = line.match(/^当前模式\s*:\s*(.*)$/))) {
			res.modeRaw = m[1].trim();
			res.modeKey = ledModeKey(res.modeRaw);
		}
		else if ((m = line.match(/^LED 状态\s*:\s*(.*)$/)))
			res.state = m[1].trim();
		else if ((m = line.match(/^\s*(\S+)\s+trigger=(\S+)\s+brightness=(\S+)(?:\s+恢复来源=(\S+))?\s*$/))) {
			res.leds.push({
				name: m[1],
				trigger: m[2],
				brightness: m[3],
				source: m[4] || ''
			});
		}
	}
	return res;
}

function loadStatus() {
	return callStatus().then(function(res) {
		res = res || {};
		var fanInfo = res.fan || {};
		var ledInfo = res.led || {};
		var fanText = fanInfo.output || '';
		var ledText = ledInfo.output || '';
		var fanError = null;
		var ledError = null;

		if (fanInfo.code != 0)
			fanError = String(fanText || '').trim() || _('fanctl status 失败（退出码 %s）').format(fanInfo.code);
		if (ledInfo.code != 0)
			ledError = String(ledText || '').trim() || _('ledctl status 失败（退出码 %s）').format(ledInfo.code);

		return {
			fan: parseFan(fanText),
			led: parseLed(ledText),
			fanError: fanError,
			ledError: ledError
		};
	}).catch(function(err) {
		var message = (err && err.message) ? err.message : String(err);
		return {
			fan: parseFan(''),
			led: parseLed(''),
			fanError: message,
			ledError: message
		};
	});
}

function kvRow(label, value) {
	var text = (value == null || value === '') ? _('未知') : value;
	return E('tr', { 'class': 'tr' }, [
		E('td', { 'class': 'td left', 'width': '32%' }, label),
		E('td', { 'class': 'td left' }, text)
	]);
}

function fanModeText(fan) {
	if (!fan.control)
		return _('未知');
	if (fan.modeKey)
		return fan.modeKey + ' — ' + fan.control;
	return fan.control;
}

function fanPowerText(fan) {
	if (fan.fanPower === '0')
		return 'gpio 0 — ' + _('关闭供电');
	if (fan.fanPower === '1')
		return 'gpio 1 — ' + _('正常供电');
	return fan.fanPowerRaw || _('未知');
}

function ledModeText(led) {
	if (!led.modeRaw)
		return _('未知');
	var label = LED_MODE_LABELS[led.modeKey];
	if (label && led.modeRaw.indexOf(led.modeKey) < 0)
		return label + ' — ' + led.modeRaw;
	return led.modeRaw;
}

function ledStateText(led) {
	if (led.state === 'on')
		return 'on — ' + _('开启');
	if (led.state === 'off')
		return 'off — ' + _('关闭');
	return led.state || _('未知');
}

return view.extend({
	load: function() {
		return loadStatus();
	},

	render: function(status) {
		this.status = status || {
			fan: parseFan(''),
			led: parseLed(''),
			fanError: null,
			ledError: null
		};
		this.noticeNode = E('div', { 'class': 'nradio-ledfan-notice' });
		this.contentNode = E('div', {});
		this.contentNode.appendChild(this.renderContent(this.status));
		this.rootNode = E('div', { 'class': 'nradio-ledfan' }, [
			this.noticeNode,
			this.contentNode
		]);
		return this.rootNode;
	},

	renderContent: function(status) {
		var self = this;
		var fan = status.fan || parseFan('');
		var led = status.led || parseLed('');
		var warnings = [];

		if (status.fanError)
			warnings.push(E('div', { 'class': 'alert-message error' },
				_('读取风扇状态失败：%s').format(status.fanError)));
		if (status.ledError)
			warnings.push(E('div', { 'class': 'alert-message error' },
				_('读取灯光状态失败：%s').format(status.ledError)));

		var fanRows = [
			kvRow(_('当前模式'), fanModeText(fan)),
			kvRow(_('CPU 温度'), fan.temp),
			kvRow(_('PWM 占空比'), fan.pwm),
			kvRow(_('目标占空比'), fan.target),
			kvRow(_('fan-hw GPIO 状态'), fanPowerText(fan)),
			kvRow(_('控制通路'), fan.driver)
		];

		var fanModeOptions = FAN_MODE_OPTIONS.map(function(opt) {
			return E('option', {
				'value': opt[0],
				'selected': (fan.modeKey === opt[0]) ? 'selected' : null
			}, opt[1]);
		});

		var fanModeSelect = E('select', {
			'class': 'cbi-input-select',
			'id': 'fanled-fan-mode'
		}, fanModeOptions);

		var fanApplyBtn = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'id': 'fanled-fan-apply',
			'click': function(ev) {
				self.handleFanApply(ev.currentTarget);
			}
		}, _('应用模式'));

		var manualDefault = (fan.manualDuty != null) ? fan.manualDuty : '';
		var manualInput = E('input', {
			'class': 'cbi-input-text',
			'id': 'fanled-fan-pct',
			'type': 'number',
			'min': '0',
			'max': '100',
			'step': '1',
			'placeholder': '0-100',
			'style': 'width:6em',
			'value': manualDefault
		});

		var manualApplyBtn = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'id': 'fanled-fan-manual-apply',
			'click': function(ev) {
				self.handleManualFan(ev.currentTarget);
			}
		}, _('应用手动占空比'));

		var ledRows = led.leds.length ? led.leds.map(function(item) {
			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, item.name),
				E('td', { 'class': 'td left' }, item.trigger),
				E('td', { 'class': 'td left' }, item.brightness),
				E('td', { 'class': 'td left' }, item.source || _('未知'))
			]);
		}) : [
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'colspan': '4' }, _('未读取到受控 LED 状态'))
			])
		];

		var ledActions = [
			['off', _('立即关闭全部 LED（4 颗面板灯 + 4 颗 RJ45 端口 link/act 灯；手动覆盖，按 manual_hold 或下一个定时边界恢复）'), false],
			['on', _('立即开启全部 LED（面板灯 + RJ45 端口 link/act 灯，临时覆盖定时熄灯时段）'), false],
			['auto', _('取消手动覆盖与永久关闭，恢复按定时时段自动控制'), false],
			['permanent-off', _('写入 ledschedule.permanent_off=1，重启后仍保持关闭；可用“恢复自动灯光”取消'), true]
		];

		var ledActionRows = ledActions.map(function(item) {
			var action = item[0];
			var desc = item[1];
			var dangerous = item[2];
			var btn = E('button', {
				'class': dangerous
					? 'btn cbi-button cbi-button-negative important'
					: 'btn cbi-button cbi-button-action',
				'click': function(ev) {
					self.handleLedAction(action, ev.currentTarget);
				}
			}, LED_ACTION_LABELS[action]);
			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left', 'width': '24%' }, LED_ACTION_LABELS[action]),
				E('td', { 'class': 'td left' }, desc),
				E('td', { 'class': 'td left', 'width': '18%' }, btn)
			]);
		});

		var schedEnabled = E('input', {
			'type': 'checkbox',
			'id': 'fanled-sched-enabled',
			'checked': led.enabled ? 'checked' : null
		});
		var schedStart = E('input', {
			'type': 'time',
			'class': 'cbi-input-text',
			'id': 'fanled-sched-start',
			'style': 'width:8em',
			'value': led.offStart || '00:00'
		});
		var schedEnd = E('input', {
			'type': 'time',
			'class': 'cbi-input-text',
			'id': 'fanled-sched-end',
			'style': 'width:8em',
			'value': led.offEnd || '06:00'
		});
		var schedHold = E('input', {
			'type': 'number',
			'class': 'cbi-input-text',
			'id': 'fanled-sched-hold',
			'min': '0',
			'max': '1440',
			'step': '1',
			'style': 'width:6em',
			'value': led.manualHold || '60'
		});
		var schedApplyBtn = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'id': 'fanled-sched-apply',
			'click': function(ev) {
				self.handleScheduleApply(ev.currentTarget);
			}
		}, _('保存定时设置'));

			var sections = [
				E('h2', {}, _('LED / 风扇控制')),
				E('p', {}, _('查看并控制 NRadio C8 内置风扇、4 颗面板指示灯，以及 lan1-3 / lan4 四个 RJ45 网口的 link/act 灯；状态来自 /usr/bin/fanctl 与 /usr/bin/ledctl。')),
			warnings.length ? E('div', {}, warnings) : ''
		];

		sections.push(E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, _('风扇状态')),
			E('table', { 'class': 'table' }, [
				E('tbody', {}, fanRows)
			]),
			E('p', {}, [
				E('button', {
					'class': 'btn',
					'click': function() {
						self.refresh();
					}
				}, _('刷新状态'))
			])
		]));

		sections.push(E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, _('风扇控制')),
			E('table', { 'class': 'table' }, [
				E('tbody', {}, [
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left', 'width': '32%' }, _('风扇模式')),
						E('td', { 'class': 'td left' }, [
							fanModeSelect,
							' ',
							fanApplyBtn
						])
					]),
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left' }, _('手动占空比 (%)')),
						E('td', { 'class': 'td left' }, [
							manualInput,
							' ',
							manualApplyBtn,
							E('div', { 'class': 'cbi-value-description' },
								_('手动固定占空比会持久化为 manual 模式（0-100）。'))
						])
					])
				])
			]),
			E('div', { 'class': 'alert-message warning' },
				_('注意：关闭风扇供电（off）会停止风扇转动，高温环境下慎用。')),
			E('p', { 'class': 'cbi-value-description' },
				_('模式说明：智能温控按原厂阈值（>85°C 100%、>60°C 90%、>50°C 75%、其余 50%）；自动曲线按温度曲线平滑控温；静音 50% / 低速 75% / 常规 90% / 狂躁 100%。'))
		]));

			sections.push(E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('面板 / RJ45 端口 LED 状态')),
			E('table', { 'class': 'table' }, [
				E('tbody', {}, [
					kvRow(_('当前模式'), ledModeText(led)),
					kvRow(_('定时熄灯时段'), led.schedule),
					kvRow(_('服务状态'), led.service),
					kvRow(_('LED 总状态'), ledStateText(led))
				])
			]),
			E('h4', {}, _('受控 LED')),
			E('table', { 'class': 'table' }, [
				E('thead', {}, E('tr', { 'class': 'tr table-titles' }, [
					E('th', { 'class': 'th left' }, _('LED')),
					E('th', { 'class': 'th left' }, _('trigger')),
					E('th', { 'class': 'th left' }, _('brightness')),
					E('th', { 'class': 'th left' }, _('恢复来源'))
				])),
				E('tbody', {}, ledRows)
			]),
				E('div', { 'class': 'alert-message warning' },
					_('受控 LED 共 8 颗：4 颗面板灯（blue:power / blue:indicator-0 / blue:indicator-1 / blue:wlan）+ 4 颗 RJ45 端口灯（lan1-3 对应 MT7531 内置 PHY，lan4 2.5G 口对应 GPY211C；每口单灯）。eth1 是板内 5G 模组链路，不是外露网口。关灯清空 PHY LED 事件位，恢复时写回全速 link/act 配置。'))
			]));

		sections.push(E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, _('定时开关灯')),
			E('table', { 'class': 'table' }, [
				E('tbody', {}, [
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left', 'width': '32%' }, _('启用每日定时熄灯')),
						E('td', { 'class': 'td left' }, [
							schedEnabled,
							E('div', { 'class': 'cbi-value-description' },
								_('开启：时段内自动关灯、时段外自动开灯；关闭：ledschedule 不干预灯光。'))
						])
					]),
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left' }, _('熄灯开始 / 开灯结束')),
						E('td', { 'class': 'td left' }, [
							schedStart,
							' → ',
							schedEnd,
							E('div', { 'class': 'cbi-value-description' },
								_('本地时间 HH:MM，支持跨零点（例如 22:30 → 07:00）；开始与结束相同视为不启用定时。'))
						])
					]),
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left' }, _('手动覆盖保持（分钟）')),
						E('td', { 'class': 'td left' }, [
							schedHold,
							' ',
							E('span', { 'class': 'cbi-value-description' },
								_('临时关灯/开灯的最长保持时间；0 = 保持到下一个时段边界（最长 1440）。'))
						])
					]),
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left' }, _('应用')),
						E('td', { 'class': 'td left' }, [
							schedApplyBtn
						])
					])
				])
			])
		]));

			sections.push(E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('面板 / RJ45 端口 LED 控制')),
			E('table', { 'class': 'table' }, [
				E('thead', {}, E('tr', { 'class': 'tr table-titles' }, [
					E('th', { 'class': 'th left' }, _('操作')),
					E('th', { 'class': 'th left' }, _('说明')),
					E('th', { 'class': 'th left' }, _('执行'))
				])),
				E('tbody', {}, ledActionRows)
			])
		]));

		return E('div', {}, sections);
	},

	refresh: function() {
		var self = this;
		return loadStatus().then(function(status) {
			self.status = status;
			if (self.contentNode) {
				while (self.contentNode.firstChild)
					self.contentNode.removeChild(self.contentNode.firstChild);
				self.contentNode.appendChild(self.renderContent(status));
			}
		});
	},

	setNotice: function(type, message) {
		var self = this;
		if (this.noticeTimer) {
			clearTimeout(this.noticeTimer);
			this.noticeTimer = null;
		}
		if (!this.noticeNode)
			return;
		while (this.noticeNode.firstChild)
			this.noticeNode.removeChild(this.noticeNode.firstChild);
		if (!message)
			return;
		this.noticeNode.appendChild(E('div', {
			'class': 'alert-message ' + (type === 'error' ? 'error' : 'success')
		}, message));
		this.noticeTimer = setTimeout(function() {
			if (self.noticeNode) {
				while (self.noticeNode.firstChild)
					self.noticeNode.removeChild(self.noticeNode.firstChild);
			}
			self.noticeTimer = null;
		}, 4000);
	},

	executeAction: function(title, callFn, btn) {
		var self = this;
		if (this.busy)
			return Promise.resolve();
		this.busy = true;
		if (btn) {
			btn.disabled = true;
			btn.classList.add('spinning');
		}
		return callFn().then(function(res) {
			res = res || {};
			if (res.ok !== true) {
				self.busy = false;
				if (btn) {
					btn.disabled = false;
					btn.classList.remove('spinning');
				}
				self.setNotice('error',
					_('%s失败：%s').format(title, res.message || _('未知错误')));
				return;
			}
			self.setNotice('success', _('%s成功').format(title));
			return self.refresh().then(function() {
				self.busy = false;
			}, function(err) {
				self.busy = false;
				throw err;
			});
		}).catch(function(err) {
			self.busy = false;
			if (btn) {
				btn.disabled = false;
				btn.classList.remove('spinning');
			}
			var message = (err && err.message) ? err.message : String(err);
			self.setNotice('error', _('%s失败：%s').format(title, message));
		});
	},

	confirmAction: function(title, message, confirmLabel, onConfirm) {
		ui.showModal(title, [
			E('p', {}, message),
			E('div', { 'class': 'right' }, [
				E('button', {
					'class': 'btn',
					'click': ui.hideModal
				}, _('取消')),
				' ',
				E('button', {
					'class': 'btn cbi-button cbi-button-negative important',
					'click': function() {
						ui.hideModal();
						onConfirm();
					}
				}, confirmLabel)
			])
		]);
	},

	handleFanApply: function(btn) {
		var select = document.getElementById('fanled-fan-mode');
		var mode = select ? select.value : '';
		var self = this;
		if (!mode) {
			this.setNotice('error', _('请选择风扇模式'));
			return;
		}
		if (mode === 'off') {
			this.confirmAction(
				_('确认关闭风扇供电'),
				_('关闭供电会停止风扇转动（fan-hw=0，PWM=0）。高温环境下可能导致过热，确定继续吗？'),
				_('确认关闭供电'),
				function() {
					self.executeAction(_('关闭风扇供电'), function() {
						return callFanMode('off');
					}, btn);
				}
			);
			return;
		}
		return this.executeAction(_('切换风扇模式'), function() {
			return callFanMode(mode);
		}, btn);
	},

	handleManualFan: function(btn) {
		var input = document.getElementById('fanled-fan-pct');
		var raw = input ? String(input.value).trim() : '';
		if (!FAN_MODE_RE.test(raw)) {
			this.setNotice('error', _('请输入 0-100 的整数占空比'));
			return;
		}
		return this.executeAction(_('设置手动占空比'), function() {
			return callFanSet(raw);
		}, btn);
	},

	handleScheduleApply: function(btn) {
		var enEl = document.getElementById('fanled-sched-enabled');
		var startEl = document.getElementById('fanled-sched-start');
		var endEl = document.getElementById('fanled-sched-end');
		var holdEl = document.getElementById('fanled-sched-hold');
		var enabled = (enEl && enEl.checked) ? '1' : '0';
		var start = startEl ? String(startEl.value || '').trim() : '';
		var end = endEl ? String(endEl.value || '').trim() : '';
		var hold = holdEl ? String(holdEl.value || '').trim() : '';
		var hmRe = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

		if (!hmRe.test(start) || !hmRe.test(end)) {
			this.setNotice('error', _('时间格式应为 HH:MM'));
			return;
		}
		if (enabled === '1' && start === end) {
			this.setNotice('error', _('熄灯开始和结束时间不能相同；如需关闭定时请取消勾选“启用每日定时熄灯”'));
			return;
		}
		if (!/^(0|[1-9][0-9]*)$/.test(hold) || parseInt(hold, 10) > 1440) {
			this.setNotice('error', _('手动覆盖保持时间必须是 0-1440 的整数分钟'));
			return;
		}
		var self = this;
		return this.executeAction(_('保存定时设置'), function() {
			return callLedSchedule(enabled, start, end, hold);
		}, btn);
	},

	handleLedAction: function(action, btn) {
		var self = this;
		var title = LED_ACTION_LABELS[action] || _('灯光操作');
		if (action === 'permanent-off') {
			this.confirmAction(
				_('确认永久关闭灯光'),
				_('此操作会写入 ledschedule.permanent_off=1，重启后面板 4 颗 LED 与 4 颗 RJ45 端口 link/act 灯仍保持关闭。之后可通过“恢复自动灯光”取消。确定继续吗？'),
				_('确认永久关闭'),
				function() {
					self.executeAction(title, function() {
						return callLedAction('permanent-off');
					}, btn);
				}
			);
			return;
		}
		return this.executeAction(title, function() {
			return callLedAction(action);
		}, btn);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
