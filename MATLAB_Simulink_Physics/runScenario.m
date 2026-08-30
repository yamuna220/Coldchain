% runScenario.m — Simulate a 5-hour power outage at 32°C ambient and plot results
s = initState();
[t, T] = fridgeModel(120, 420, 32, 90, 720);   % 5h outage, 32°C ambient

n = numel(t);  D = zeros(1,n);  V = D;  S = D;
for k = 1:n
    s = stepDamage(s, T(k), 1);
    D(k) = s.damage;  V(k) = s.viability;  S(k) = s.spoiled;
end

fig = figure('Color','w', 'Name', 'ColdChain Outage Scenario', 'Position', [100 100 800 650]);
subplot(3,1,1); plot(t/60,T,'LineWidth',1.4); yline(8,'r--');
    ylabel('Temp (°C)'); title('Fridge temperature during 5-hour outage'); grid on

subplot(3,1,2); plot(t/60,D,'LineWidth',1.4); yline(s.DMAX,'r--');
    ylabel('Damage points'); grid on

subplot(3,1,3); plot(t/60,V,'LineWidth',1.4); hold on
    kk = find(S,1); if ~isempty(kk), xline(t(kk)/60,'r','SPOILED'); end
    ylabel('Viability (%)'); xlabel('Time (hours)'); ylim([0 105]); grid on

fprintf('Peak %.1f°C | final damage %.0f | spoiled: %d\n', max(T), s.damage, s.spoiled);

% Save figure for documentation
saveas(fig, 'runScenario_plot.png');
