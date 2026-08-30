function results = simulateColdChainDigitalTwin(scenarioName, varargin)
% simulateColdChainDigitalTwin - High-Fidelity Cold Chain Thermal Digital Twin
%
% Models refrigerator thermal dynamics, compressor hysteresis, power/door states,
% and virtual DS18B20 12-bit sensor noise and quantization.
%
% Scenarios:
%   'NORMAL', 'POWER_OUTAGE', 'DOOR_OPEN', 'COOLING_FAILURE', 
%   'HIGH_AMBIENT', 'RECOVERY', 'ALL'

    if nargin < 1, scenarioName = 'ALL'; end

    % -------------------------------------------------------------
    % 1. PHYSICAL & HARDWARE PARAMETERS
    % -------------------------------------------------------------
    p = struct();
    p.C_thermal       = 18000;   % [J/°C] Effective chamber thermal capacitance
    p.R_ins           = 0.25;    % [°C/W] Wall insulation thermal resistance (tau_leak = 4500s ~ 75min)
    p.R_door          = 0.025;   % [°C/W] Convective resistance when door is open (tau_door = 450s ~ 7.5min)
    p.Q_max_cool      = 140;     % [W] Rated compressor thermal extraction power
    p.T_set           = 4.0;     % [°C] Target setpoint
    p.T_upper         = 5.0;     % [°C] Compressor Turn-ON threshold (hysteresis)
    p.T_lower         = 3.0;     % [°C] Compressor Turn-OFF threshold (hysteresis)
    p.cop_base        = 1.0;     % Base COP coefficient
    p.cop_alpha       = 0.008;   % COP degradation per °C ambient rise above 25°C
    
    % Sensor model (DS18B20)
    p.sensor_tau      = 10.0;    % [s] Probe thermal mass time constant
    p.sensor_noise_std= 0.03;    % [°C] Analog Gaussian thermal noise
    p.sensor_lsb      = 0.0625;  % [°C] 12-bit DS18B20 quantization step (1/16 °C)
    p.dt              = 1.0;     % [s] Simulation step size

    if strcmpi(scenarioName, 'ALL')
        scenarios = {'NORMAL', 'POWER_OUTAGE', 'DOOR_OPEN', 'COOLING_FAILURE', 'HIGH_AMBIENT', 'RECOVERY'};
        results = struct();
        for i = 1:numel(scenarios)
            results.(scenarios{i}) = runSingleScenario(scenarios{i}, p);
        end
        plotAllScenarios(results);
    else
        results = runSingleScenario(scenarioName, p);
        plotSingleScenario(results, scenarioName);
    end
end

function data = runSingleScenario(scenarioName, p)
    dt = p.dt;
    
    switch upper(scenarioName)
        case 'NORMAL'
            t_total = 7200; % 2 hours
            t = (0:dt:t_total)';
            T_amb = 24.0 * ones(size(t));
            power_state = ones(size(t));
            door_state = zeros(size(t));
            compressor_healthy = ones(size(t));
            T_init = 4.2;
            
        case 'POWER_OUTAGE'
            t_total = 10800; % 3 hours
            t = (0:dt:t_total)';
            T_amb = 26.0 * ones(size(t));
            power_state = ones(size(t));
            % Power cut from 30 min (1800s) to 120 min (7200s)
            power_state(t >= 1800 & t <= 7200) = 0;
            door_state = zeros(size(t));
            compressor_healthy = ones(size(t));
            T_init = 4.0;
            
        case 'DOOR_OPEN'
            t_total = 7200; % 2 hours
            t = (0:dt:t_total)';
            T_amb = 25.0 * ones(size(t));
            power_state = ones(size(t));
            door_state = zeros(size(t));
            % Door opened from 30 min (1800s) to 50 min (3000s)
            door_state(t >= 1800 & t <= 3000) = 1;
            compressor_healthy = ones(size(t));
            T_init = 4.0;
            
        case 'COOLING_FAILURE'
            t_total = 10800; % 3 hours
            t = (0:dt:t_total)';
            T_amb = 25.0 * ones(size(t));
            power_state = ones(size(t)); % Power is ON, but compressor fails
            door_state = zeros(size(t));
            compressor_healthy = ones(size(t));
            % Compressor fails at 30 min (1800s)
            compressor_healthy(t >= 1800) = 0;
            T_init = 4.0;
            
        case 'HIGH_AMBIENT'
            t_total = 10800; % 3 hours
            t = (0:dt:t_total)';
            % Ambient rises to 40°C heatwave
            T_amb = 25.0 + 15.0 * (1 - exp(-max(0, t - 1800) / 1800));
            power_state = ones(size(t));
            door_state = zeros(size(t));
            compressor_healthy = ones(size(t));
            T_init = 4.0;
            
        case 'RECOVERY'
            t_total = 7200; % 2 hours
            t = (0:dt:t_total)';
            T_amb = 25.0 * ones(size(t));
            power_state = ones(size(t));
            door_state = zeros(size(t));
            compressor_healthy = ones(size(t));
            T_init = 13.5; % Starting from a compromised warm state (13.5°C)
    end
    
    N = numel(t);
    T_int = zeros(N, 1);
    T_sensor_raw = zeros(N, 1);
    T_ds18b20 = zeros(N, 1);
    cooling_state = zeros(N, 1);
    
    % Initial states
    T_cur = T_init;
    T_probe = T_init;
    comp_state = 0;
    if T_cur >= p.T_upper
        comp_state = 1;
    end
    
    rng(42); % Reproducible sensor noise
    
    for k = 1:N
        % 1. Thermostat Hysteresis Control
        if comp_state == 1 && T_cur <= p.T_lower
            comp_state = 0;
        elseif comp_state == 0 && T_cur >= p.T_upper
            comp_state = 1;
        end
        
        % Active cooling commanded only if power ON and compressor healthy
        is_cooling = comp_state && power_state(k) && compressor_healthy(k);
        cooling_state(k) = is_cooling;
        
        % 2. Thermal Power Balance
        % Passive wall conduction leak
        Q_leak = (T_amb(k) - T_cur) / p.R_ins;
        
        % Door infiltration leak
        Q_door = door_state(k) * (T_amb(k) - T_cur) / p.R_door;
        
        % Active cooling extraction
        cop_eff = max(0.5, p.cop_base - p.cop_alpha * (T_amb(k) - 25.0));
        Q_cool = is_cooling * p.Q_max_cool * cop_eff;
        
        % Net heat flow
        Q_net = Q_leak + Q_door - Q_cool;
        
        % 3. Thermal State Integration (Euler)
        dT_dt = Q_net / p.C_thermal;
        T_cur = T_cur + dT_dt * dt;
        T_int(k) = T_cur;
        
        % 4. Virtual DS18B20 Sensor Dynamics
        % Thermal probe lag
        dT_probe = (T_cur - T_probe) / p.sensor_tau;
        T_probe = T_probe + dT_probe * dt;
        T_sensor_raw(k) = T_probe;
        
        % Noise + 12-bit Quantization (0.0625°C LSB)
        noise = p.sensor_noise_std * randn();
        T_ds18b20(k) = round((T_probe + noise) / p.sensor_lsb) * p.sensor_lsb;
    end
    
    % Output data table / struct
    data = struct();
    data.scenario             = scenarioName;
    data.timestamp            = t;                    % [s]
    data.time_min             = t / 60;               % [min]
    data.internal_temperature = T_int;                % [°C] True physical
    data.ambient_temperature  = T_amb;                % [°C]
    data.power_state          = power_state;          % 1 / 0
    data.door_state           = door_state;           % 1 / 0
    data.cooling_state        = cooling_state;        % 1 / 0
    data.sensor_temperature   = T_ds18b20;            % [°C] DS18B20 measurement
end

function plotSingleScenario(d, name)
    fig = figure('Color','w','Name', ['ColdChain Scenario: ' name], 'Position', [100 100 900 550], 'Visible', 'off');
    
    subplot(3,1,[1 2]);
    plot(d.time_min, d.ambient_temperature, 'r--', 'LineWidth', 1.2, 'DisplayName', 'T_{ambient}');
    hold on;
    plot(d.time_min, d.internal_temperature, 'b-', 'LineWidth', 1.6, 'DisplayName', 'T_{internal} (True)');
    plot(d.time_min, d.sensor_temperature, 'k:', 'LineWidth', 1.1, 'DisplayName', 'T_{DS18B20} (Measured)');
    yline(8.0, 'r--', 'LineWidth', 1.2, 'DisplayName', 'WHO Safe Upper (8°C)');
    yline(2.0, 'c--', 'LineWidth', 1.2, 'DisplayName', 'WHO Safe Lower (2°C)');
    yline(4.0, 'g:', 'LineWidth', 1.0, 'DisplayName', 'Target (4°C)');
    fill([0 max(d.time_min) max(d.time_min) 0], [2 2 8 8], [0.8 0.95 0.8], 'FaceAlpha', 0.25, 'EdgeColor', 'none', 'DisplayName', 'Safe 2-8°C Zone');
    grid on; box on;
    ylabel('Temperature (°C)', 'FontSize', 11);
    title(['ColdChain Thermal Digital Twin — Scenario: ' strrep(name, '_', ' ')], 'FontSize', 13, 'FontWeight', 'bold');
    legend('Location', 'northeastoutside');
    
    subplot(3,1,3);
    plot(d.time_min, d.power_state * 2.2, 'm-', 'LineWidth', 1.3, 'DisplayName', 'Power (ON/OFF)');
    hold on;
    plot(d.time_min, d.door_state * 1.1, 'c-', 'LineWidth', 1.3, 'DisplayName', 'Door (OPEN/CLOSED)');
    plot(d.time_min, d.cooling_state * 0.5, 'b-', 'LineWidth', 1.3, 'DisplayName', 'Cooling (ACTIVE)');
    ylim([-0.2 2.6]);
    yticks([0.5 1.1 2.2]);
    yticklabels({'Cooling', 'Door', 'Power'});
    grid on; box on;
    xlabel('Time (minutes)', 'FontSize', 11);
    ylabel('Digital States', 'FontSize', 10);
    legend('Location', 'northeastoutside');
    
    filename = fullfile('c:\Users\aksha\Downloads\aegis_adc_research_papers\ColdChainAUC', ['scenario_' lower(name) '.png']);
    saveas(fig, filename);
    close(fig);
end

function plotAllScenarios(results)
    scenarios = fieldnames(results);
    fig = figure('Color','w','Name', 'ColdChain Scenarios Overview', 'Position', [50 50 1400 900], 'Visible', 'off');
    
    for i = 1:numel(scenarios)
        d = results.(scenarios{i});
        subplot(3, 2, i);
        
        plot(d.time_min, d.ambient_temperature, 'r--', 'LineWidth', 1.1); hold on;
        plot(d.time_min, d.internal_temperature, 'b-', 'LineWidth', 1.4);
        plot(d.time_min, d.sensor_temperature, 'k:', 'LineWidth', 1.0);
        yline(8.0, 'r:', '8°C');
        yline(2.0, 'c:', '2°C');
        yline(4.0, 'g:', '4°C');
        grid on; box on;
        title(['Scenario ' num2str(i) ': ' strrep(d.scenario, '_', ' ')], 'FontWeight', 'bold');
        xlabel('Time (min)'); ylabel('Temp (°C)');
        ylim([0 max(45, max(d.ambient_temperature)+2)]);
        
        % Save individual scenario plot as well
        plotSingleScenario(d, d.scenario);
    end
    
    saveas(fig, 'c:\Users\aksha\Downloads\aegis_adc_research_papers\ColdChainAUC\all_scenarios_overview.png');
    close(fig);
end
