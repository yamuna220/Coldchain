function streamColdChainTwin(varargin)
% streamColdChainTwin - Live Telemetry Bridge from MATLAB Digital Twin to Node.js Backend
%
% Connects the physics/thermal model + DS18B20 virtual sensor directly to your
% backend via HTTP POST /api/telemetry.
%
% Usage:
%   streamColdChainTwin()                                  % Default scenario (POWER_OUTAGE), localhost:3000
%   streamColdChainTwin('Scenario', 'DOOR_OPEN')           % Specific scenario
%   streamColdChainTwin('ApiUrl', 'http://localhost:3000/api/telemetry', 'DeviceId', 'ESP-001')
%   streamColdChainTwin('SpeedFactor', 10)                 % 10x real-time simulation
%   streamColdChainTwin('Mode', 'LIVE_INTERACTIVE')        % Live interactive runtime
%
% Supported Scenarios:
%   'NORMAL', 'POWER_OUTAGE', 'DOOR_OPEN', 'COOLING_FAILURE', 'HIGH_AMBIENT', 'RECOVERY'

    % -------------------------------------------------------------
    % 1. PARSE CONFIGURATION & OPTIONS
    % -------------------------------------------------------------
    p = inputParser;
    addParameter(p, 'ApiUrl', 'http://localhost:3001/api/telemetry', @ischar);
    addParameter(p, 'DeviceId', 'ESP-001', @ischar);
    addParameter(p, 'Scenario', 'POWER_OUTAGE', @ischar);
    addParameter(p, 'Mode', 'SCENARIO_STREAM', @ischar); % 'SCENARIO_STREAM' or 'LIVE_INTERACTIVE'
    addParameter(p, 'SampleIntervalSec', 1.0, @isnumeric);
    addParameter(p, 'SpeedFactor', 5.0, @isnumeric);    % 5x accelerated playback
    addParameter(p, 'MaxSteps', 500, @isnumeric);       % Steps limit (0 = infinite)
    parse(p, varargin{:});
    
    cfg = p.Results;
    
    fprintf('==========================================================\n');
    fprintf('   ColdChain AUC — MATLAB Digital Twin Telemetry Bridge   \n');
    fprintf('==========================================================\n');
    fprintf(' Target Endpoint : %s\n', cfg.ApiUrl);
    fprintf(' Device ID       : %s\n', cfg.DeviceId);
    fprintf(' Mode            : %s\n', cfg.Mode);
    fprintf(' Scenario        : %s\n', cfg.Scenario);
    fprintf(' Speed Factor    : %.1fx\n', cfg.SpeedFactor);
    fprintf(' Sample Interval : %.1f s\n', cfg.SampleIntervalSec);
    fprintf('==========================================================\n\n');

    % Setup HTTP Request options
    httpOptions = weboptions(...
        'MediaType', 'application/json', ...
        'Timeout', 2.0, ...
        'RequestMethod', 'post');

    % -------------------------------------------------------------
    % 2. EXECUTE STREAMING
    % -------------------------------------------------------------
    if strcmpi(cfg.Mode, 'SCENARIO_STREAM')
        streamScenarioData(cfg, httpOptions);
    else
        streamLiveInteractive(cfg, httpOptions);
    end
end

function streamScenarioData(cfg, httpOptions)
    % Run physical simulation model
    fprintf('[INFO] Simulating physical thermal trajectory for scenario: %s...\n', cfg.Scenario);
    data = simulateColdChainDigitalTwin(cfg.Scenario);
    
    numSamples = numel(data.timestamp);
    if cfg.MaxSteps > 0
        numSamples = min(numSamples, cfg.MaxSteps);
    end
    
    fprintf('[INFO] Starting streaming of %d telemetry packets...\n', numSamples);
    fprintf('---------------------------------------------------------------------------------\n');
    fprintf(' Step | Time (m) | T_DS18B20 (°C) | T_amb (°C) | Power | Door | Cool | Backend Status\n');
    fprintf('---------------------------------------------------------------------------------\n');
    
    pauseDuration = (cfg.SampleIntervalSec / max(1.0, cfg.SpeedFactor));
    baseEpochMs = int64(posixtime(datetime('now')) * 1000);
    consecutiveErrors = 0;
    
    for k = 1:numSamples
        % Build JSON payload
        t_sim_s = data.timestamp(k);
        currentTimestampMs = baseEpochMs + int64(t_sim_s * 1000);
        
        payload = struct(...
            'deviceId',             cfg.DeviceId, ...
            'timestamp',            currentTimestampMs, ...
            'temperature',          data.sensor_temperature(k), ...
            'batteryLevel',         98, ...
            'signalStrength',       -65, ...
            'internal_temperature', data.sensor_temperature(k), ...
            'internal_temp_true',   data.internal_temperature(k), ...
            'ambient_temperature',  data.ambient_temperature(k), ...
            'power_state',          logical(data.power_state(k)), ...
            'door_state',           logical(data.door_state(k)), ...
            'cooling_state',        logical(data.cooling_state(k)));
            
        % Send HTTP POST
        try
            response = webwrite(cfg.ApiUrl, payload, httpOptions);
            backendStatus = 'HTTP 200 OK';
            consecutiveErrors = 0;
        catch ME
            backendStatus = sprintf('ERR: %s', ME.identifier);
            if contains(ME.message, 'Connection refused') || contains(ME.message, 'cannot be reached')
                backendStatus = 'Server Offline (Local Mock)';
            end
            consecutiveErrors = consecutiveErrors + 1;
        end
        
        % Log to console
        fprintf(' %4d | %8.1f | %14.4f | %10.1f | %5d | %4d | %4d | %s\n', ...
            k, data.time_min(k), data.sensor_temperature(k), data.ambient_temperature(k), ...
            data.power_state(k), data.door_state(k), data.cooling_state(k), backendStatus);
            
        if consecutiveErrors == 1 && k == 1
            fprintf('\n[NOTE] Backend at %s is not actively listening. Telemetry will continue running locally.\n\n', cfg.ApiUrl);
        end
        
        pause(pauseDuration);
    end
    
    fprintf('---------------------------------------------------------------------------------\n');
    fprintf('[SUCCESS] Telemetry streaming complete (%d samples sent).\n', numSamples);
end

function streamLiveInteractive(cfg, httpOptions)
    % Real-time dynamic simulation loop with state updates
    fprintf('[INFO] Initializing live interactive thermal digital twin...\n');
    
    % Physical parameters
    C_thermal  = 18000;
    R_ins      = 0.25;
    R_door     = 0.025;
    Q_max_cool = 140;
    T_upper    = 5.0;
    T_lower    = 3.0;
    sensor_tau = 10.0;
    sensor_lsb = 0.0625;
    
    % Initial states
    T_cur     = 4.2;
    T_probe   = 4.2;
    comp_on   = false;
    pwr_state = true;
    door_open = false;
    comp_ok   = true;
    T_amb     = 25.0;
    
    dt = cfg.SampleIntervalSec;
    pauseDur = (dt / max(1.0, cfg.SpeedFactor));
    baseEpochMs = int64(posixtime(datetime('now')) * 1000);
    
    k = 0;
    fprintf('[INFO] Live streaming active. Press Ctrl+C in MATLAB to stop.\n\n');
    
    while true
        k = k + 1;
        
        % Thermostat logic
        if ~comp_on && T_cur >= T_upper
            comp_on = true;
        elseif comp_on && T_cur <= T_lower
            comp_on = false;
        end
        
        is_cooling = comp_on && pwr_state && comp_ok;
        
        % Thermal balance
        Q_leak = (T_amb - T_cur) / R_ins;
        Q_door = double(door_open) * (T_amb - T_cur) / R_door;
        cop_eff = max(0.5, 1.0 - 0.008 * (T_amb - 25.0));
        Q_cool = double(is_cooling) * Q_max_cool * cop_eff;
        
        Q_net = Q_leak + Q_door - Q_cool;
        dT_dt = Q_net / C_thermal;
        T_cur = T_cur + dT_dt * dt;
        
        % Sensor dynamics
        dT_probe = (T_cur - T_probe) / sensor_tau;
        T_probe = T_probe + dT_probe * dt;
        noise = 0.03 * randn();
        T_ds18b20 = round((T_probe + noise) / sensor_lsb) * sensor_lsb;
        
        % Construct payload
        currentTimestampMs = baseEpochMs + int64(k * dt * 1000);
        payload = struct(...
            'deviceId',             cfg.DeviceId, ...
            'timestamp',            currentTimestampMs, ...
            'temperature',          T_ds18b20, ...
            'internal_temperature', T_ds18b20, ...
            'internal_temp_true',   T_cur, ...
            'ambient_temperature',  T_amb, ...
            'power_state',          pwr_state, ...
            'door_state',           door_open, ...
            'cooling_state',        is_cooling);
            
        try
            response = webwrite(cfg.ApiUrl, payload, httpOptions);
            status = 'HTTP 200';
        catch
            status = 'Local Telemetry';
        end
        
        fprintf('[LIVE] Step %4d | T_DS18B20 = %6.4f°C | Pwr=%d | Door=%d | Cool=%d | %s\n', ...
            k, T_ds18b20, pwr_state, door_open, is_cooling, status);
            
        if cfg.MaxSteps > 0 && k >= cfg.MaxSteps
            break;
        end
        
        pause(pauseDur);
    end
end
