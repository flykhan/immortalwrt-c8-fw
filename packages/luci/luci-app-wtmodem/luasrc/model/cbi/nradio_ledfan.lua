-- NRadio C8 风扇 / 面板 LED 控制（参考原厂 NROS/Mwrt 的 LED/风扇功能）
-- 原厂与当前固件都只能控制 4 颗面板 GPIO 灯；RJ45 物理网口灯由 MT7531 硬件 link/act 驱动。
local m, section

m = Map("fancontrol", translate("风扇 / 面板灯光控制"))
m.pageaction = false
m.description = translate("参考原厂 NROS/Mwrt：控制内置风扇档位/智能温控与 4 颗面板指示灯（blue:power / indicator-0 / indicator-1 / wlan）。RJ45 物理网口灯由 MT7531 硬件 link/act 控制，原厂固件也没有软件开关。")

section = m:section(NamedSection, "main", "fancontrol")
section.addremove = false
section.anonymous = true

local function cmd_output(cmd)
    local lsys = require "luci.sys"
    local out = lsys.exec(cmd .. " 2>&1") or ""
    out = out:gsub("\r", "")
    if out == "" then out = "已执行" end
    return out
end

local function status_text(cmd, lines)
    local lsys = require "luci.sys"
    local out = lsys.exec(cmd .. " 2>&1") or ""
    out = out:gsub("\r", "")
    local keep = {}
    local n = 0
    for line in out:gmatch("[^\n]+") do
        n = n + 1
        if n > lines then break end
        keep[#keep + 1] = line
    end
    return table.concat(keep, " | ")
end

local fan_status = section:option(DummyValue, "_fan_status", translate("风扇当前状态"))
fan_status.value = status_text("/usr/bin/fanctl status", 9)
local led_status = section:option(DummyValue, "_led_status", translate("灯光当前状态"))
led_status.value = status_text("/usr/bin/ledctl status", 4)

local function add_button(name, label, desc, cmd)
    local b = section:option(Button, name, label, desc)
    function b.write(self, section)
        local out = cmd_output(cmd)
        out = out:gsub("'", " "):gsub("\n", "\\n")
        luci.http.write("<script>alert('" .. out .. "');</script>")
        return nil
    end
    return b
end

add_button("fan_mode_smart", translate("风扇：智能温控"), translate("原厂 Mwrt 风格阈值：>85C 100%、>60C 90%、>50C 75%、其余 50%"), "/usr/bin/fanctl mode smart")
add_button("fan_mode_auto", translate("风扇：自动曲线"), translate("按 fancontrol 温度曲线平滑控温（默认）"), "/usr/bin/fanctl mode auto")
add_button("fan_mode_0", translate("风扇：静音档"), translate("固定 50% 占空比"), "/usr/bin/fanctl mode 0")
add_button("fan_mode_1", translate("风扇：低速档"), translate("固定 75% 占空比"), "/usr/bin/fanctl mode 1")
add_button("fan_mode_2", translate("风扇：常规档"), translate("固定 90% 占空比"), "/usr/bin/fanctl mode 2")
add_button("fan_mode_3", translate("风扇：狂躁档"), translate("固定 100% 占空比"), "/usr/bin/fanctl mode 3")
add_button("fan_mode_off", translate("风扇：关闭供电"), translate("关闭 fan-hw 供电并停转；高温环境慎用"), "/usr/bin/fanctl mode off")

add_button("led_temp_off", translate("临时关闭所有灯光"), translate("手动关灯（默认 60 分钟后恢复自动）"), "/usr/bin/ledctl off; /usr/bin/ledctl status")
add_button("led_temp_on", translate("临时开启所有灯光"), translate("手动开灯（临时覆盖定时）"), "/usr/bin/ledctl on; /usr/bin/ledctl status")
add_button("led_auto", translate("恢复自动灯光控制"), translate("取消手动覆盖与永久关闭，按定时时段执行"), "/usr/bin/ledctl auto; /usr/bin/ledctl status")
add_button("led_perm_off", translate("永久关闭所有灯光"), translate("写入 ledschedule.permanent_off=1，重启后仍保持关闭；可用“恢复自动灯光控制”取消"), "/usr/bin/ledctl permanent-off; /usr/bin/ledctl status")

return m
